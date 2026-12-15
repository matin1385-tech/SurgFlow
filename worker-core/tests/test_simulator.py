"""Unit & integration tests for stochastic log-normal Monte Carlo simulator."""

from __future__ import annotations

from core.data_generator import GeneratorConfig, HospitalDataGenerator
from core.models import SimulationConfig, SolverConfig, SolverStatus
from core.simulator import MonteCarloSimulator
from core.solver import ORSchedulingSolver


def test_monte_carlo_500_iterations_metrics_and_determinism() -> None:
    scenario = HospitalDataGenerator(
        GeneratorConfig(num_ors=4, num_surgeons=10, num_anesthesiologists=3, num_cases=30, seed=55)
    ).generate()
    opt = ORSchedulingSolver(SolverConfig(time_limit_seconds=5.0)).solve(scenario)
    assert opt.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)

    sim = MonteCarloSimulator(SimulationConfig(iterations=500, on_time_tolerance_min=10, seed=99))
    result = sim.run(scenario, opt.scheduled_cases)

    assert result.iterations == 500
    assert 0.0 <= result.overtime_probability_pct <= 100.0
    assert 0.0 <= result.icu_bottleneck_risk_pct <= 100.0
    assert 0.0 <= result.on_time_start_rate_pct <= 100.0
    assert result.p95_overtime_min >= result.p50_overtime_min >= 0.0
    assert result.expected_overtime_min >= 0.0
    assert len(result.per_or_metrics) == 4
    assert sum(b.count for b in result.overtime_histogram) == 500

    # Reproducibility with identical seed
    result_repeat = sim.run(scenario, opt.scheduled_cases)
    assert result.model_dump() == result_repeat.model_dump()


def test_buffered_p80_schedule_reduces_stochastic_overtime_risk() -> None:
    scenario = HospitalDataGenerator(
        GeneratorConfig(num_ors=4, num_surgeons=10, num_anesthesiologists=3, num_cases=32, seed=77)
    ).generate()
    solver_cfg = SolverConfig(time_limit_seconds=6.0)
    sim = MonteCarloSimulator(SimulationConfig(iterations=500, seed=42))

    # Nominal (unbuffered) schedule
    nominal_opt = ORSchedulingSolver(solver_cfg).solve(scenario)
    nominal_sim = sim.run(scenario, nominal_opt.scheduled_cases)

    # P80 buffered schedule
    buffered_opt, buffered_sim = sim.evaluate_buffered_schedule(
        scenario=scenario,
        quantile=0.80,
        solver_config=solver_cfg,
    )

    assert buffered_opt.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    assert buffered_sim.iterations == 500
    # Buffered durations should significantly lower expected overtime and/or improve on-time starts
    assert (
        buffered_sim.expected_overtime_min <= nominal_sim.expected_overtime_min
        or buffered_sim.on_time_start_rate_pct >= nominal_sim.on_time_start_rate_pct
    )
