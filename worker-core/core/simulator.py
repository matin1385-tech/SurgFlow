"""Stochastic log-normal Monte Carlo simulator for OR schedule stress-testing."""

from __future__ import annotations

import heapq
import math

import numpy as np
from scipy.stats import lognorm

from core.models import (
    EquipmentType,
    HistogramBin,
    OptimizationResult,
    OrRiskMetrics,
    Scenario,
    ScheduledCase,
    SimulationConfig,
    SimulationResult,
    SolverConfig,
)
from core.solver import ORSchedulingSolver


class MonteCarloSimulator:
    """Runs N stochastic iterations sampling log-normal surgery durations to quantify schedule risk.

    Computes:
      - Overtime Probability (%) & Expected / P50 / P95 Total Overtime (mins)
      - Downstream ICU Bottleneck Risk (%) & Expected Peak ICU Usage
      - On-Time Start Rate (%)
      - Per-OR overtime breakdown & overtime distribution histogram
    """

    def __init__(self, config: SimulationConfig | None = None) -> None:
        self.config = config or SimulationConfig()

    def run(
        self,
        scenario: Scenario,
        scheduled_cases: list[ScheduledCase],
    ) -> SimulationResult:
        iterations = self.config.iterations
        if not scheduled_cases:
            return SimulationResult(
                iterations=iterations,
                overtime_probability_pct=0.0,
                expected_overtime_min=0.0,
                p50_overtime_min=0.0,
                p95_overtime_min=0.0,
                icu_bottleneck_risk_pct=0.0,
                expected_peak_icu_beds=0.0,
                on_time_start_rate_pct=100.0,
                per_or_metrics=[
                    OrRiskMetrics(
                        or_id=r.id,
                        overtime_probability_pct=0.0,
                        expected_overtime_min=0.0,
                        p95_overtime_min=0.0,
                    )
                    for r in scenario.resources.operating_rooms
                ],
                overtime_histogram=[],
            )

        rng = np.random.default_rng(self.config.seed)
        or_map = scenario.resources.get_or_map()
        surg_map = scenario.resources.get_surgeon_map()
        anesth_map = scenario.resources.get_anesthesiologist_map()
        equip_cap = scenario.resources.get_equipment_capacity()
        case_map = {c.id: c for c in scenario.cases}

        ordered = sorted(scheduled_cases, key=lambda sc: (sc.start_time_min, sc.or_id, sc.case_id))
        num_cases = len(ordered)

        # Sample (iterations x num_cases) actual durations from each case's LogNormal(mu, sigma)
        sampled_durations = np.empty((iterations, num_cases), dtype=np.float64)
        for idx, sc in enumerate(ordered):
            case = case_map[sc.case_id]
            dist = lognorm(s=case.duration_dist.sigma, scale=math.exp(case.duration_dist.mu))
            draws = dist.rvs(size=iterations, random_state=rng)
            # Enforce clinically realistic lower floor (at least 15 minutes)
            sampled_durations[:, idx] = np.maximum(15.0, draws)

        rooms = scenario.resources.operating_rooms
        or_ids = [r.id for r in rooms]
        or_index = {rid: i for i, rid in enumerate(or_ids)}
        num_ors = len(or_ids)

        or_overtimes = np.zeros((iterations, num_ors), dtype=np.float64)
        total_overtimes = np.zeros(iterations, dtype=np.float64)
        peak_icu_per_iter = np.zeros(iterations, dtype=np.int32)
        on_time_counts = np.zeros(iterations, dtype=np.int32)

        icu_window = float(scenario.resources.icu_stay_window_min)
        icu_cap = scenario.resources.icu_bed_capacity
        tolerance = float(self.config.on_time_tolerance_min)

        # Pre-extract per-case static metadata for tight inner simulation loop
        case_meta = []
        for sc in ordered:
            case = case_map[sc.case_id]
            room = or_map[sc.or_id]
            surg = surg_map[sc.surgeon_id]
            anesth = anesth_map[sc.anesthesiologist_id]
            case_meta.append(
                (
                    float(sc.start_time_min),
                    sc.or_id,
                    or_index[sc.or_id],
                    float(room.turnover_time_min),
                    float(room.close_time_min),
                    sc.surgeon_id,
                    float(surg.buffer_time_min),
                    sc.anesthesiologist_id,
                    float(anesth.buffer_time_min),
                    tuple(case.required_equipment),
                    case.requires_icu,
                )
            )

        for it in range(iterations):
            or_ready: dict[str, float] = {r.id: float(r.open_time_min) for r in rooms}
            or_max_end: dict[str, float] = {r.id: float(r.close_time_min) for r in rooms}
            surg_ready: dict[str, float] = {s.id: float(s.shift_start_min) for s in scenario.resources.surgeons}
            anesth_ready: dict[str, float] = {
                a.id: float(a.shift_start_min) for a in scenario.resources.anesthesiologists
            }
            equip_heaps: dict[EquipmentType, list[float]] = {
                eq: [0.0] * cap for eq, cap in equip_cap.items()
            }
            icu_events: list[tuple[float, int]] = []
            on_time = 0

            row = sampled_durations[it]
            for idx, (
                planned_start,
                or_id,
                _,
                or_turnover,
                _,
                surg_id,
                surg_buf,
                anesth_id,
                anesth_buf,
                req_equip,
                req_icu,
            ) in enumerate(case_meta):
                ready = max(planned_start, or_ready[or_id], surg_ready[surg_id], anesth_ready[anesth_id])
                for eq in req_equip:
                    earliest_unit = equip_heaps[eq][0]
                    if earliest_unit > ready:
                        ready = earliest_unit

                if ready <= planned_start + tolerance:
                    on_time += 1

                actual_end = ready + float(row[idx])
                or_ready[or_id] = actual_end + or_turnover
                if actual_end > or_max_end[or_id]:
                    or_max_end[or_id] = actual_end

                surg_ready[surg_id] = actual_end + surg_buf
                anesth_ready[anesth_id] = actual_end + anesth_buf

                for eq in req_equip:
                    heapq.heapreplace(equip_heaps[eq], actual_end)

                if req_icu:
                    icu_events.append((actual_end, 1))
                    icu_events.append((actual_end + icu_window, -1))

            # Record per-OR and total overtime for iteration
            iter_total_ot = 0.0
            for r in rooms:
                ot = max(0.0, or_max_end[r.id] - float(r.close_time_min))
                or_overtimes[it, or_index[r.id]] = ot
                iter_total_ot += ot
            total_overtimes[it] = iter_total_ot
            on_time_counts[it] = on_time

            # Sweep-line for peak concurrent post-op ICU occupancy
            if icu_events:
                icu_events.sort(key=lambda e: (e[0], e[1]))
                cur_icu = 0
                max_icu = 0
                for _, delta in icu_events:
                    cur_icu += delta
                    if cur_icu > max_icu:
                        max_icu = cur_icu
                peak_icu_per_iter[it] = max_icu

        # Aggregate KPIs
        overtime_prob_pct = round(float(np.mean(total_overtimes > 0.0) * 100.0), 2)
        expected_ot = round(float(np.mean(total_overtimes)), 2)
        p50_ot = round(float(np.percentile(total_overtimes, 50)), 2)
        p95_ot = round(float(np.percentile(total_overtimes, 95)), 2)
        icu_risk_pct = round(float(np.mean(peak_icu_per_iter > icu_cap) * 100.0), 2)
        expected_peak_icu = round(float(np.mean(peak_icu_per_iter)), 2)
        on_time_rate_pct = round(float(np.sum(on_time_counts) / (iterations * num_cases) * 100.0), 2)

        per_or_metrics = [
            OrRiskMetrics(
                or_id=r.id,
                overtime_probability_pct=round(float(np.mean(or_overtimes[:, idx] > 0.0) * 100.0), 2),
                expected_overtime_min=round(float(np.mean(or_overtimes[:, idx])), 2),
                p95_overtime_min=round(float(np.percentile(or_overtimes[:, idx], 95)), 2),
            )
            for idx, r in enumerate(rooms)
        ]

        # Build 10-bin overtime histogram for frontend visualization
        counts, edges = np.histogram(total_overtimes, bins=10)
        histogram = [
            HistogramBin(
                bin_start_min=round(float(edges[i]), 1),
                bin_end_min=round(float(edges[i + 1]), 1),
                count=int(counts[i]),
            )
            for i in range(len(counts))
        ]

        return SimulationResult(
            iterations=iterations,
            overtime_probability_pct=overtime_prob_pct,
            expected_overtime_min=expected_ot,
            p50_overtime_min=p50_ot,
            p95_overtime_min=p95_ot,
            icu_bottleneck_risk_pct=icu_risk_pct,
            expected_peak_icu_beds=expected_peak_icu,
            on_time_start_rate_pct=on_time_rate_pct,
            per_or_metrics=per_or_metrics,
            overtime_histogram=histogram,
        )

    def evaluate_buffered_schedule(
        self,
        scenario: Scenario,
        quantile: float = 0.75,
        solver_config: SolverConfig | None = None,
    ) -> tuple[OptimizationResult, SimulationResult]:
        """Generate a P75/P80 buffered schedule and stress-test it with Monte Carlo simulation."""
        base_cfg = solver_config or SolverConfig()
        buffered_cfg = base_cfg.model_copy(update={"duration_quantile": quantile})
        opt_result = ORSchedulingSolver(buffered_cfg).solve(scenario)
        sim_result = self.run(scenario, opt_result.scheduled_cases)
        return opt_result, sim_result
