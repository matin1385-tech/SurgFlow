"""Event-driven dynamic rescheduler for surgery overruns and emergency arrivals."""

from __future__ import annotations

from core.models import (
    CaseChangeSummary,
    DisruptionType,
    EmergencyDisruption,
    OptimizationResult,
    OverrunDisruption,
    RescheduleConfig,
    RescheduleResult,
    Scenario,
    ScheduledCase,
    SolverStatus,
)
from core.solver import ORSchedulingSolver


class DynamicRescheduler:
    """Real-time disruption handler with lock/freeze policies and stability penalties.

    Supports:
      1. Surgery Overrun: Active surgery runs X minutes longer than planned.
      2. Emergency Arrival: Priority-5 emergency arrives at time T and must start within 30 minutes.
    """

    def __init__(self, config: RescheduleConfig | None = None) -> None:
        self.config = config or RescheduleConfig()
        self.solver = ORSchedulingSolver(self.config.solver_config)

    def handle_overrun(
        self,
        scenario: Scenario,
        current_schedule: list[ScheduledCase],
        disruption: OverrunDisruption,
    ) -> RescheduleResult:
        baseline = {sc.case_id: sc for sc in current_schedule}
        if disruption.case_id not in baseline:
            raise ValueError(
                f"Overrun case '{disruption.case_id}' is not present in the current schedule."
            )

        now = disruption.current_time_min
        freeze_cutoff = now + self.config.freeze_window_min
        or_map = scenario.resources.get_or_map()
        surg_map = scenario.resources.get_surgeon_map()
        anesth_map = scenario.resources.get_anesthesiologist_map()

        target = baseline[disruption.case_id]
        new_dur = target.duration_min + disruption.overrun_minutes
        new_end = target.start_time_min + new_dur
        target_room = or_map[target.or_id]
        target_surg = surg_map[target.surgeon_id]
        target_anesth = anesth_map[target.anesthesiologist_id]

        # Build updated locked representation of the overrunning case
        updated_target = target.model_copy(
            update={
                "duration_min": new_dur,
                "end_time_min": new_end,
                "turnover_end_min": new_end + target_room.turnover_time_min,
                "overtime_min": max(0, new_end - target_room.close_time_min),
                "is_locked": True,
            }
        )

        # Lock all completed & in-progress cases (start_time <= current_time)
        locked: dict[str, ScheduledCase] = {}
        for cid, sc in baseline.items():
            if cid == disruption.case_id:
                locked[cid] = updated_target
            elif sc.start_time_min <= now:
                locked[cid] = sc.model_copy(update={"is_locked": True})

        # Freeze cases starting within next freeze_window_min unless directly impacted by the overrun
        for cid, sc in baseline.items():
            if cid in locked:
                continue
            if now < sc.start_time_min <= freeze_cutoff:
                conflicts_or = (
                    sc.or_id == target.or_id
                    and sc.start_time_min < new_end + target_room.turnover_time_min
                )
                conflicts_surg = (
                    sc.surgeon_id == target.surgeon_id
                    and sc.start_time_min < new_end + target_surg.buffer_time_min
                )
                conflicts_anesth = (
                    sc.anesthesiologist_id == target.anesthesiologist_id
                    and sc.start_time_min < new_end + target_anesth.buffer_time_min
                )
                if not (conflicts_or or conflicts_surg or conflicts_anesth):
                    locked[cid] = sc.model_copy(update={"is_locked": True})

        # Update scenario case estimated duration for the overrunning case
        updated_cases = [
            c.model_copy(update={"estimated_duration_min": new_dur}) if c.id == disruption.case_id else c
            for c in scenario.cases
        ]
        updated_scenario = scenario.model_copy(update={"cases": updated_cases})

        opt_result = self.solver.solve(
            updated_scenario,
            locked_assignments=locked,
            baseline_assignments=baseline,
            earliest_start_override=now,
            duration_overrides={disruption.case_id: new_dur},
        )

        # Fallback: if frozen window somehow caused infeasibility (e.g., equipment/ICU conflict),
        # release the freeze window while keeping completed/in-progress cases locked.
        if opt_result.status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE):
            strict_locked = {
                cid: (updated_target if cid == disruption.case_id else sc.model_copy(update={"is_locked": True}))
                for cid, sc in baseline.items()
                if cid == disruption.case_id or sc.start_time_min <= now
            }
            opt_result = self.solver.solve(
                updated_scenario,
                locked_assignments=strict_locked,
                baseline_assignments=baseline,
                earliest_start_override=now,
                duration_overrides={disruption.case_id: new_dur},
            )
            locked = strict_locked

        return self._build_reschedule_result(
            disruption_type=DisruptionType.OVERRUN,
            current_time_min=now,
            baseline=baseline,
            locked_ids=set(locked.keys()),
            opt_result=opt_result,
        )

    def handle_emergency(
        self,
        scenario: Scenario,
        current_schedule: list[ScheduledCase],
        disruption: EmergencyDisruption,
    ) -> RescheduleResult:
        baseline = {sc.case_id: sc for sc in current_schedule}
        now = disruption.current_time_min
        freeze_cutoff = now + self.config.freeze_window_min

        # Prepare the Priority-5 emergency case with strict arrival & max-wait window
        emerg_case = disruption.emergency_case.model_copy(
            update={
                "priority": 5,
                "is_emergency": True,
                "arrival_time_min": now,
                "max_wait_min": disruption.max_start_delay_min,
            }
        )

        # Append emergency case to scenario (replacing if same ID already exists)
        updated_cases = [c for c in scenario.cases if c.id != emerg_case.id] + [emerg_case]
        updated_scenario = scenario.model_copy(update={"cases": updated_cases})

        # Partition locks:
        #   hard_locked: completed & in-progress cases (start_time <= current_time)
        #   soft_frozen: cases starting within next freeze_window_min
        hard_locked: dict[str, ScheduledCase] = {
            cid: sc.model_copy(update={"is_locked": True})
            for cid, sc in baseline.items()
            if sc.start_time_min <= now
        }
        with_freeze_locked: dict[str, ScheduledCase] = dict(hard_locked)
        for cid, sc in baseline.items():
            if cid not in with_freeze_locked and now < sc.start_time_min <= freeze_cutoff:
                with_freeze_locked[cid] = sc.model_copy(update={"is_locked": True})

        # Pass 1: Respect freeze window while mandating the emergency starts within max_start_delay_min
        used_locked = with_freeze_locked
        opt_result = self.solver.solve(
            updated_scenario,
            locked_assignments=with_freeze_locked,
            baseline_assignments=baseline,
            earliest_start_override=now,
            mandatory_case_ids={emerg_case.id},
        )

        # Pass 2: If freeze window blocked the emergency, override freeze window (per clinical policy)
        if (
            opt_result.status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
            and self.config.allow_freeze_override_for_emergency
        ):
            used_locked = hard_locked
            opt_result = self.solver.solve(
                updated_scenario,
                locked_assignments=hard_locked,
                baseline_assignments=baseline,
                earliest_start_override=now,
                mandatory_case_ids={emerg_case.id},
            )

        # Pass 3: If all compatible ORs/staff are physically in-progress for > max_start_delay_min,
        # relax max_wait_min so the solver schedules the emergency at the earliest physically possible slot.
        if opt_result.status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE):
            relaxed_emerg = emerg_case.model_copy(update={"max_wait_min": None})
            relaxed_cases = [c for c in scenario.cases if c.id != emerg_case.id] + [relaxed_emerg]
            relaxed_scenario = scenario.model_copy(update={"cases": relaxed_cases})
            used_locked = hard_locked
            opt_result = self.solver.solve(
                relaxed_scenario,
                locked_assignments=hard_locked,
                baseline_assignments=baseline,
                earliest_start_override=now,
                mandatory_case_ids={emerg_case.id},
            )

        return self._build_reschedule_result(
            disruption_type=DisruptionType.EMERGENCY,
            current_time_min=now,
            baseline=baseline,
            locked_ids=set(used_locked.keys()),
            opt_result=opt_result,
        )

    @staticmethod
    def _build_reschedule_result(
        *,
        disruption_type: DisruptionType,
        current_time_min: int,
        baseline: dict[str, ScheduledCase],
        locked_ids: set[str],
        opt_result: OptimizationResult,
    ) -> RescheduleResult:
        new_map = {sc.case_id: sc for sc in opt_result.scheduled_cases}
        changes: list[CaseChangeSummary] = []
        locked_out: list[str] = []
        moved_out: list[str] = []
        bumped_out: list[str] = []
        added_out: list[str] = []

        all_ids = sorted(set(baseline.keys()) | set(new_map.keys()))
        for cid in all_ids:
            prev = baseline.get(cid)
            curr = new_map.get(cid)

            if prev is not None and curr is None:
                bumped_out.append(cid)
                changes.append(
                    CaseChangeSummary(
                        case_id=cid,
                        change_type="BUMPED",
                        previous_or_id=prev.or_id,
                        previous_start_min=prev.start_time_min,
                    )
                )
            elif prev is None and curr is not None:
                added_out.append(cid)
                changes.append(
                    CaseChangeSummary(
                        case_id=cid,
                        change_type="ADDED",
                        new_or_id=curr.or_id,
                        new_start_min=curr.start_time_min,
                    )
                )
            elif prev is not None and curr is not None:
                if cid in locked_ids:
                    locked_out.append(cid)
                    changes.append(
                        CaseChangeSummary(
                            case_id=cid,
                            change_type="LOCKED",
                            previous_or_id=prev.or_id,
                            new_or_id=curr.or_id,
                            previous_start_min=prev.start_time_min,
                            new_start_min=curr.start_time_min,
                            delta_start_min=curr.start_time_min - prev.start_time_min,
                        )
                    )
                elif curr.or_id != prev.or_id or curr.start_time_min != prev.start_time_min:
                    moved_out.append(cid)
                    changes.append(
                        CaseChangeSummary(
                            case_id=cid,
                            change_type="MOVED",
                            previous_or_id=prev.or_id,
                            new_or_id=curr.or_id,
                            previous_start_min=prev.start_time_min,
                            new_start_min=curr.start_time_min,
                            delta_start_min=curr.start_time_min - prev.start_time_min,
                        )
                    )
                else:
                    changes.append(
                        CaseChangeSummary(
                            case_id=cid,
                            change_type="UNCHANGED",
                            previous_or_id=prev.or_id,
                            new_or_id=curr.or_id,
                            previous_start_min=prev.start_time_min,
                            new_start_min=curr.start_time_min,
                            delta_start_min=0,
                        )
                    )

        return RescheduleResult(
            disruption_type=disruption_type,
            current_time_min=current_time_min,
            optimization=opt_result,
            changes=changes,
            locked_case_ids=locked_out,
            moved_case_ids=moved_out,
            bumped_case_ids=bumped_out,
            added_case_ids=added_out,
        )
