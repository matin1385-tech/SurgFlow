"""Google OR-Tools CP-SAT Operating Room Scheduling & Resource Optimization Solver."""

from __future__ import annotations

import time
from collections import defaultdict

from ortools.sat.python import cp_model

from core.models import (
    EquipmentType,
    OptimizationResult,
    Scenario,
    ScheduledCase,
    ScheduleKPIs,
    SolverConfig,
    SolverStatus,
)
from core.validator import compute_peak_icu_usage

# Priority-to-penalty multiplier: ensures strict triage hierarchy (5=Emergency >> 4 >> 3 >> 2 >> 1)
_PRIORITY_PENALTY_FACTOR: dict[int, int] = {
    1: 1,
    2: 3,
    3: 7,
    4: 15,
    5: 100,
}

_STATUS_MAP: dict[int, SolverStatus] = {
    cp_model.OPTIMAL: SolverStatus.OPTIMAL,
    cp_model.FEASIBLE: SolverStatus.FEASIBLE,
    cp_model.INFEASIBLE: SolverStatus.INFEASIBLE,
    cp_model.MODEL_INVALID: SolverStatus.MODEL_INVALID,
    cp_model.UNKNOWN: SolverStatus.UNKNOWN,
}


class ORSchedulingSolver:
    """Constraint Programming (CP-SAT) optimizer for multi-OR hospital scheduling.

    Enforces all hard constraints:
      - No-overlap per OR (including mandatory turnover/cleaning time)
      - No-overlap per Surgeon (including inter-case buffer, shift bounds & max daily hours)
      - No-overlap per Anesthesiologist (including buffer, shift bounds & max daily hours)
      - Specialty compatibility between surgical cases and operating rooms
      - Cumulative capacity for shared critical equipment (C-Arm, Laparoscopy, Da Vinci)
      - Cumulative capacity for downstream post-op ICU beds

    Minimizes multi-objective weighted penalty:
      Z = w1 * sum(OR Idle) + w2 * sum(OR & Staff Overtime)
          + w3 * sum(Priority-Weighted Unscheduled Cases)
          + w4 * sum(Reschedule Deviation Penalty)
    """

    def __init__(self, config: SolverConfig | None = None) -> None:
        self.config = config or SolverConfig()

    def solve(
        self,
        scenario: Scenario,
        *,
        locked_assignments: dict[str, ScheduledCase] | None = None,
        baseline_assignments: dict[str, ScheduledCase] | None = None,
        earliest_start_override: int | None = None,
        duration_overrides: dict[str, int] | None = None,
        mandatory_case_ids: set[str] | None = None,
    ) -> OptimizationResult:
        t_start = time.perf_counter()
        locked = locked_assignments or {}
        baseline = baseline_assignments or {}
        dur_overrides = duration_overrides or {}
        mandatory = mandatory_case_ids or set()

        model = cp_model.CpModel()
        resources = scenario.resources
        or_map = resources.get_or_map()
        surg_map = resources.get_surgeon_map()
        anesth_map = resources.get_anesthesiologist_map()
        equip_cap = resources.get_equipment_capacity()

        # Compute safe horizon upper bound accommodating any locked overruns + ICU window
        max_locked_end = max((sc.end_time_min for sc in locked.values()), default=0)
        horizon_start = min(
            scenario.horizon_start_min,
            min((r.open_time_min for r in resources.operating_rooms), default=scenario.horizon_start_min),
        )
        horizon_end = max(
            scenario.horizon_end_min,
            max((r.hard_close_time_min for r in resources.operating_rooms), default=scenario.horizon_end_min),
            max_locked_end,
        )
        max_turnover = max((r.turnover_time_min for r in resources.operating_rooms), default=30)
        max_buffer = max(
            max((s.buffer_time_min for s in resources.surgeons), default=20),
            max((a.buffer_time_min for a in resources.anesthesiologists), default=15),
        )
        extended_horizon = horizon_end + max(max_turnover, max_buffer, resources.icu_stay_window_min) + 60

        # Track per-resource intervals & expressions
        or_intervals: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
        surg_intervals: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
        anesth_intervals: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
        equip_intervals: dict[EquipmentType, list[cp_model.IntervalVar]] = defaultdict(list)
        icu_intervals: list[cp_model.IntervalVar] = []

        surg_duration_terms: dict[str, list[cp_model.LinearExpr]] = defaultdict(list)
        anesth_duration_terms: dict[str, list[cp_model.LinearExpr]] = defaultdict(list)
        or_busy_terms: dict[str, list[cp_model.LinearExpr]] = defaultdict(list)

        # Variables stored for solution extraction
        is_scheduled_vars: dict[str, cp_model.IntVar] = {}
        start_vars: dict[str, cp_model.IntVar] = {}
        end_vars: dict[str, cp_model.IntVar] = {}
        x_or_vars: dict[tuple[str, str], cp_model.IntVar] = {}
        y_anesth_vars: dict[tuple[str, str], cp_model.IntVar] = {}
        effective_durations: dict[str, int] = {}

        # Track OR overtime variables
        or_overtime_vars: dict[str, cp_model.IntVar] = {}
        for room in resources.operating_rooms:
            max_ot = max(room.max_overtime_min, max_locked_end - room.close_time_min, 0)
            or_overtime_vars[room.id] = model.NewIntVar(0, max_ot, f"ot_or_{room.id}")

        # Track surgeon overtime (past standard OR close time)
        std_close_ref = max(r.close_time_min for r in resources.operating_rooms)
        surg_overtime_vars: dict[str, cp_model.IntVar] = {}
        for surg in resources.surgeons:
            max_s_ot = max(0, max(surg.shift_end_min, max_locked_end) - std_close_ref)
            surg_overtime_vars[surg.id] = model.NewIntVar(0, max_s_ot, f"ot_surg_{surg.id}")

        # Track locked durations per surgeon/anesthesiologist (in case an overrun exceeds daily cap)
        locked_surg_dur: dict[str, int] = defaultdict(int)
        locked_anesth_dur: dict[str, int] = defaultdict(int)
        for cid, lsc in locked.items():
            d = dur_overrides.get(cid, lsc.duration_min)
            locked_surg_dur[lsc.surgeon_id] += d
            locked_anesth_dur[lsc.anesthesiologist_id] += d

        deviation_terms: list[cp_model.LinearExpr] = []
        weights = self.config.weights

        for case in scenario.cases:
            cid = case.id
            surgeon = surg_map[case.surgeon_id]
            is_locked = cid in locked

            if cid in dur_overrides:
                dur = dur_overrides[cid]
            elif is_locked:
                dur = locked[cid].duration_min
            else:
                dur = case.effective_duration(self.config.duration_quantile)
            effective_durations[cid] = dur

            compatible_ors = [r for r in resources.operating_rooms if case.specialty in r.specialties]

            # Decision variables
            if is_locked:
                lsc = locked[cid]
                sched = model.NewConstant(1)
                start_v = model.NewConstant(lsc.start_time_min)
                end_v = model.NewConstant(lsc.start_time_min + dur)
            else:
                sched = model.NewBoolVar(f"sched_{cid}")
                if cid in mandatory:
                    model.Add(sched == 1)

                lb = max(horizon_start, surgeon.shift_start_min)
                if case.arrival_time_min is not None:
                    lb = max(lb, case.arrival_time_min)
                if earliest_start_override is not None:
                    lb = max(lb, earliest_start_override)

                ub = min(horizon_end - dur, surgeon.shift_end_min - dur)
                if case.arrival_time_min is not None and case.max_wait_min is not None:
                    ub = min(ub, case.arrival_time_min + case.max_wait_min)

                if not compatible_ors or lb > ub:
                    # Case cannot feasibly be scheduled within horizon/shift bounds
                    model.Add(sched == 0)
                    start_v = model.NewConstant(horizon_start)
                    end_v = model.NewConstant(horizon_start + dur)
                else:
                    start_v = model.NewIntVar(lb, ub, f"start_{cid}")
                    end_v = model.NewIntVar(lb + dur, ub + dur, f"end_{cid}")
                    model.Add(end_v == start_v + dur)

            is_scheduled_vars[cid] = sched
            start_vars[cid] = start_v
            end_vars[cid] = end_v

            # --- Operating Room Assignment & NoOverlap (with turnover) ---
            or_choice_vars: list[cp_model.IntVar] = []
            for room in compatible_ors:
                if is_locked:
                    x_var = model.NewConstant(1 if locked[cid].or_id == room.id else 0)
                else:
                    x_var = model.NewBoolVar(f"x_{cid}_{room.id}")
                x_or_vars[(cid, room.id)] = x_var
                or_choice_vars.append(x_var)

                if not is_locked:
                    model.Add(start_v >= room.open_time_min).OnlyEnforceIf(x_var)
                    model.Add(end_v <= room.hard_close_time_min).OnlyEnforceIf(x_var)

                # Turnover-inclusive interval prevents any overlap or cleaning-gap violation
                or_end_turnover = model.NewIntVar(
                    horizon_start, extended_horizon, f"or_end_{cid}_{room.id}"
                )
                model.Add(or_end_turnover == start_v + dur + room.turnover_time_min)
                or_intv = model.NewOptionalIntervalVar(
                    start_v, dur + room.turnover_time_min, or_end_turnover, x_var, f"or_intv_{cid}_{room.id}"
                )
                or_intervals[room.id].append(or_intv)
                or_busy_terms[room.id].append(dur * x_var)

                # OR Overtime lower bound: ot_or[r] >= end[c] - r.close_time_min when assigned to r
                model.Add(or_overtime_vars[room.id] >= end_v - room.close_time_min).OnlyEnforceIf(x_var)

            if or_choice_vars:
                model.Add(sum(or_choice_vars) == sched)
            else:
                model.Add(sched == 0)

            # --- Surgeon NoOverlap (with buffer) & Overtime ---
            surg_end_buf = model.NewIntVar(horizon_start, extended_horizon, f"surg_end_{cid}")
            model.Add(surg_end_buf == start_v + dur + surgeon.buffer_time_min)
            surg_intv = model.NewOptionalIntervalVar(
                start_v, dur + surgeon.buffer_time_min, surg_end_buf, sched, f"surg_intv_{cid}"
            )
            surg_intervals[surgeon.id].append(surg_intv)
            surg_duration_terms[surgeon.id].append(dur * sched)
            model.Add(surg_overtime_vars[surgeon.id] >= end_v - std_close_ref).OnlyEnforceIf(sched)

            # --- Anesthesiologist Assignment & NoOverlap (with buffer) ---
            anesth_choice_vars: list[cp_model.IntVar] = []
            for anesth in resources.anesthesiologists:
                if is_locked:
                    y_var = model.NewConstant(1 if locked[cid].anesthesiologist_id == anesth.id else 0)
                else:
                    y_var = model.NewBoolVar(f"y_{cid}_{anesth.id}")
                y_anesth_vars[(cid, anesth.id)] = y_var
                anesth_choice_vars.append(y_var)

                if not is_locked:
                    model.Add(start_v >= anesth.shift_start_min).OnlyEnforceIf(y_var)
                    model.Add(end_v <= anesth.shift_end_min).OnlyEnforceIf(y_var)

                anesth_end_buf = model.NewIntVar(
                    horizon_start, extended_horizon, f"anesth_end_{cid}_{anesth.id}"
                )
                model.Add(anesth_end_buf == start_v + dur + anesth.buffer_time_min)
                anesth_intv = model.NewOptionalIntervalVar(
                    start_v, dur + anesth.buffer_time_min, anesth_end_buf, y_var, f"anesth_intv_{cid}_{anesth.id}"
                )
                anesth_intervals[anesth.id].append(anesth_intv)
                anesth_duration_terms[anesth.id].append(dur * y_var)

            model.Add(sum(anesth_choice_vars) == sched)

            # --- Shared Critical Equipment Cumulative Intervals ---
            for eq in case.required_equipment:
                eq_intv = model.NewOptionalIntervalVar(
                    start_v, dur, end_v, sched, f"eq_{eq.value}_{cid}"
                )
                equip_intervals[eq].append(eq_intv)

            # --- Downstream Post-Op ICU Bed Cumulative Interval ---
            if case.requires_icu:
                icu_end = model.NewIntVar(horizon_start, extended_horizon, f"icu_end_{cid}")
                model.Add(icu_end == end_v + resources.icu_stay_window_min)
                icu_intv = model.NewOptionalIntervalVar(
                    end_v, resources.icu_stay_window_min, icu_end, sched, f"icu_intv_{cid}"
                )
                icu_intervals.append(icu_intv)

            # --- Rescheduling Stability / Deviation Penalty (w4) ---
            if not is_locked and cid in baseline and weights.w_deviation > 0:
                prev = baseline[cid]
                dev_min = model.NewIntVar(0, horizon_end - horizon_start, f"dev_{cid}")
                model.Add(dev_min >= start_v - prev.start_time_min).OnlyEnforceIf(sched)
                model.Add(dev_min >= prev.start_time_min - start_v).OnlyEnforceIf(sched)
                deviation_terms.append(weights.w_deviation * dev_min)

                # Penalize moving a case to a different OR
                prev_or_var = x_or_vars.get((cid, prev.or_id))
                if prev_or_var is not None and weights.room_change_penalty > 0:
                    room_changed = model.NewBoolVar(f"rc_{cid}")
                    model.Add(room_changed >= sched - prev_or_var)
                    deviation_terms.append(weights.room_change_penalty * room_changed)

        # --- Global Hard Constraints ---
        for room in resources.operating_rooms:
            if or_intervals[room.id]:
                model.AddNoOverlap(or_intervals[room.id])

        for surg in resources.surgeons:
            if surg_intervals[surg.id]:
                model.AddNoOverlap(surg_intervals[surg.id])
                cap = max(surg.max_daily_minutes, locked_surg_dur[surg.id])
                model.Add(sum(surg_duration_terms[surg.id]) <= cap)

        for anesth in resources.anesthesiologists:
            if anesth_intervals[anesth.id]:
                model.AddNoOverlap(anesth_intervals[anesth.id])
                cap = max(anesth.max_daily_minutes, locked_anesth_dur[anesth.id])
                model.Add(sum(anesth_duration_terms[anesth.id]) <= cap)

        for eq_type, intvs in equip_intervals.items():
            if intvs:
                model.AddCumulative(intvs, [1] * len(intvs), equip_cap[eq_type])

        if icu_intervals:
            model.AddCumulative(icu_intervals, [1] * len(icu_intervals), resources.icu_bed_capacity)

        # --- Multi-Objective Function ---
        objective_terms: list[cp_model.LinearExpr] = []

        # 1. w1 * OR Idle Time
        if weights.w_idle > 0:
            for room in resources.operating_rooms:
                idle_v = model.NewIntVar(0, room.standard_capacity_min, f"idle_{room.id}")
                model.Add(idle_v >= room.standard_capacity_min - sum(or_busy_terms[room.id]))
                objective_terms.append(weights.w_idle * idle_v)

        # 2. w2 * (OR Overtime + Staff Overtime)
        if weights.w_overtime > 0:
            for ot_var in or_overtime_vars.values():
                objective_terms.append(weights.w_overtime * ot_var)
            for s_ot_var in surg_overtime_vars.values():
                objective_terms.append(max(1, weights.w_overtime // 3) * s_ot_var)

        # 3. w3 * Priority-Weighted Unscheduled Cases
        for case in scenario.cases:
            p_factor = _PRIORITY_PENALTY_FACTOR[case.priority]
            objective_terms.append(weights.w_unscheduled * p_factor * (1 - is_scheduled_vars[case.id]))

        # 4. w4 * Reschedule Deviation Penalty
        objective_terms.extend(deviation_terms)

        # 5. Emergency earliness preference: minimize wait time for life-threatening emergencies
        for case in scenario.cases:
            if case.is_emergency and case.id not in locked and case.arrival_time_min is not None:
                wait_var = model.NewIntVar(0, horizon_end - horizon_start, f"emerg_wait_{case.id}")
                model.Add(wait_var >= start_vars[case.id] - case.arrival_time_min).OnlyEnforceIf(
                    is_scheduled_vars[case.id]
                )
                objective_terms.append(25 * wait_var)

        model.Minimize(sum(objective_terms))

        # --- Solve ---
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = self.config.time_limit_seconds
        solver.parameters.num_search_workers = self.config.num_workers
        # For large enterprise hospitals (120+ cases), allow 1.5% relative optimality gap for fast convergence
        if len(scenario.cases) >= 120:
            solver.parameters.relative_gap_limit = 0.015
        raw_status = solver.Solve(model)
        solve_time = round(time.perf_counter() - t_start, 4)
        status = _STATUS_MAP.get(raw_status, SolverStatus.UNKNOWN)

        if status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE):
            return OptimizationResult(
                status=status,
                solve_time_seconds=solve_time,
                objective_value=None,
                scheduled_cases=[],
                unscheduled_case_ids=[c.id for c in scenario.cases],
                kpis=ScheduleKPIs(
                    or_utilization_pct=0.0,
                    total_idle_min=sum(r.standard_capacity_min for r in resources.operating_rooms),
                    total_overtime_min=0,
                    scheduled_count=0,
                    unscheduled_count=len(scenario.cases),
                    high_priority_unscheduled_count=sum(1 for c in scenario.cases if c.priority >= 4),
                    total_deviation_min=0,
                    peak_icu_usage=0,
                ),
            )

        # --- Extract Solution ---
        scheduled_cases: list[ScheduledCase] = []
        unscheduled_ids: list[str] = []

        for case in scenario.cases:
            cid = case.id
            if solver.Value(is_scheduled_vars[cid]) == 0:
                unscheduled_ids.append(cid)
                continue

            assigned_or = next(
                r.id
                for r in resources.operating_rooms
                if (cid, r.id) in x_or_vars and solver.Value(x_or_vars[(cid, r.id)]) == 1
            )
            assigned_anesth = next(
                a.id
                for a in resources.anesthesiologists
                if solver.Value(y_anesth_vars[(cid, a.id)]) == 1
            )
            start_min = int(solver.Value(start_vars[cid]))
            dur = effective_durations[cid]
            end_min = start_min + dur
            room = or_map[assigned_or]
            overtime_min = max(0, end_min - room.close_time_min)
            prev_sc = baseline.get(cid)
            dev_min = abs(start_min - prev_sc.start_time_min) if prev_sc is not None else 0

            scheduled_cases.append(
                ScheduledCase(
                    case_id=cid,
                    or_id=assigned_or,
                    surgeon_id=case.surgeon_id,
                    anesthesiologist_id=assigned_anesth,
                    start_time_min=start_min,
                    end_time_min=end_min,
                    turnover_end_min=end_min + room.turnover_time_min,
                    duration_min=dur,
                    overtime_min=overtime_min,
                    is_locked=cid in locked,
                    deviation_min=dev_min,
                )
            )

        scheduled_cases.sort(key=lambda sc: (sc.or_id, sc.start_time_min))
        kpis = self._compute_kpis(scenario, scheduled_cases, unscheduled_ids)

        return OptimizationResult(
            status=status,
            solve_time_seconds=solve_time,
            objective_value=round(float(solver.ObjectiveValue()), 2),
            scheduled_cases=scheduled_cases,
            unscheduled_case_ids=unscheduled_ids,
            kpis=kpis,
        )

    @staticmethod
    def _compute_kpis(
        scenario: Scenario,
        scheduled_cases: list[ScheduledCase],
        unscheduled_ids: list[str],
    ) -> ScheduleKPIs:
        rooms = scenario.resources.operating_rooms
        case_map = {c.id: c for c in scenario.cases}

        total_std_capacity = sum(r.standard_capacity_min for r in rooms)
        or_busy_std: dict[str, int] = {r.id: 0 for r in rooms}
        or_max_end: dict[str, int] = {r.id: r.close_time_min for r in rooms}

        for sc in scheduled_cases:
            room = next(r for r in rooms if r.id == sc.or_id)
            # Surgery time falling inside standard operating window [open, close]
            std_overlap = max(0, min(sc.end_time_min, room.close_time_min) - max(sc.start_time_min, room.open_time_min))
            or_busy_std[sc.or_id] += std_overlap
            if sc.end_time_min > or_max_end[sc.or_id]:
                or_max_end[sc.or_id] = sc.end_time_min

        total_busy_std = sum(or_busy_std.values())
        total_idle = max(0, total_std_capacity - total_busy_std)
        utilization_pct = round((total_busy_std / total_std_capacity) * 100.0, 2) if total_std_capacity > 0 else 0.0
        total_overtime = sum(max(0, or_max_end[r.id] - r.close_time_min) for r in rooms)
        high_prio_unscheduled = sum(1 for cid in unscheduled_ids if case_map[cid].priority >= 4)
        total_deviation = sum(sc.deviation_min for sc in scheduled_cases)
        peak_icu = compute_peak_icu_usage(scenario, scheduled_cases)

        return ScheduleKPIs(
            or_utilization_pct=utilization_pct,
            total_idle_min=total_idle,
            total_overtime_min=total_overtime,
            scheduled_count=len(scheduled_cases),
            unscheduled_count=len(unscheduled_ids),
            high_priority_unscheduled_count=high_prio_unscheduled,
            total_deviation_min=total_deviation,
            peak_icu_usage=peak_icu,
        )
