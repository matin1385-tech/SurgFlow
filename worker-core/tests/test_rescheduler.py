"""Unit & integration tests for DynamicRescheduler (overruns & emergency arrivals)."""

from __future__ import annotations

from core.data_generator import GeneratorConfig, HospitalDataGenerator, generate_emergency_case
from core.models import (
    DisruptionType,
    EmergencyDisruption,
    OverrunDisruption,
    RescheduleConfig,
    SolverConfig,
    SolverStatus,
    Specialty,
)
from core.rescheduler import DynamicRescheduler
from core.solver import ORSchedulingSolver
from core.validator import validate_schedule


def test_rescheduler_handles_surgery_overrun_with_locks_and_zero_violations() -> None:
    scenario = HospitalDataGenerator(
        GeneratorConfig(
            num_ors=4,
            num_surgeons=10,
            num_anesthesiologists=3,
            num_cases=28,
            seed=21,
        )
    ).generate()

    baseline_opt = ORSchedulingSolver(SolverConfig(time_limit_seconds=6.0)).solve(scenario)
    assert baseline_opt.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    assert validate_schedule(scenario, baseline_opt.scheduled_cases).is_valid

    # Pick an early morning case that is in progress at 09:00 (540 min)
    in_progress = [
        sc for sc in baseline_opt.scheduled_cases
        if sc.start_time_min <= 540 < sc.end_time_min
    ]
    assert in_progress, "Expected at least one surgery in progress at 09:00"
    target = in_progress[0]

    overrun_min = 45
    rescheduler = DynamicRescheduler(
        RescheduleConfig(
            freeze_window_min=30,
            solver_config=SolverConfig(time_limit_seconds=6.0),
        )
    )
    res = rescheduler.handle_overrun(
        scenario=scenario,
        current_schedule=baseline_opt.scheduled_cases,
        disruption=OverrunDisruption(
            current_time_min=540,
            case_id=target.case_id,
            overrun_minutes=overrun_min,
        ),
    )

    assert res.disruption_type == DisruptionType.OVERRUN
    assert res.optimization.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)

    new_map = {sc.case_id: sc for sc in res.optimization.scheduled_cases}
    # Overrunning case stays locked at its original start time with extended duration
    assert target.case_id in new_map
    assert new_map[target.case_id].start_time_min == target.start_time_min
    assert new_map[target.case_id].duration_min == target.duration_min + overrun_min
    assert new_map[target.case_id].is_locked is True

    # All cases started at or before current_time remain locked at their exact original start & OR
    for prev_sc in baseline_opt.scheduled_cases:
        if prev_sc.start_time_min <= 540:
            assert prev_sc.case_id in new_map
            assert new_map[prev_sc.case_id].start_time_min == prev_sc.start_time_min
            assert new_map[prev_sc.case_id].or_id == prev_sc.or_id

    # Zero hard constraint violations in rescheduled plan
    validation = validate_schedule(
        scenario, res.optimization.scheduled_cases, ignore_locked_overrun_bounds=True
    )
    assert validation.is_valid, f"Reschedule overrun violations: {validation.violations}"


def test_rescheduler_injects_priority_5_emergency_within_30_minutes() -> None:
    scenario = HospitalDataGenerator(
        GeneratorConfig(
            num_ors=5,
            num_surgeons=12,
            num_anesthesiologists=4,
            num_cases=30,
            seed=33,
        )
    ).generate()

    baseline_opt = ORSchedulingSolver(SolverConfig(time_limit_seconds=6.0)).solve(scenario)
    assert baseline_opt.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)

    # Pick an arrival time 15 minutes before a GENERAL OR finishes its morning case + turnover,
    # guaranteeing that starting within 30 minutes is physically feasible if electives are preempted.
    general_or_ids = {
        r.id for r in scenario.resources.operating_rooms if Specialty.GENERAL in r.specialties
    }
    morning_general_ends = sorted(
        sc.turnover_end_min
        for sc in baseline_opt.scheduled_cases
        if sc.or_id in general_or_ids and sc.start_time_min >= 450
    )
    assert morning_general_ends
    arrival_time = max(480, morning_general_ends[0] - 15)
    emergency_case = generate_emergency_case(
        scenario=scenario,
        arrival_time_min=arrival_time,
        specialty=Specialty.GENERAL,
        max_wait_min=30,
        duration_min=75,
        requires_icu=True,
        case_id="EMERG-TRAUMA-01",
        current_schedule=baseline_opt.scheduled_cases,
    )

    rescheduler = DynamicRescheduler(
        RescheduleConfig(
            freeze_window_min=30,
            allow_freeze_override_for_emergency=True,
            solver_config=SolverConfig(time_limit_seconds=8.0),
        )
    )
    res = rescheduler.handle_emergency(
        scenario=scenario,
        current_schedule=baseline_opt.scheduled_cases,
        disruption=EmergencyDisruption(
            current_time_min=arrival_time,
            emergency_case=emergency_case,
            max_start_delay_min=30,
        ),
    )

    assert res.disruption_type == DisruptionType.EMERGENCY
    assert res.optimization.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    assert "EMERG-TRAUMA-01" in res.added_case_ids

    new_map = {sc.case_id: sc for sc in res.optimization.scheduled_cases}
    emerg_sc = new_map["EMERG-TRAUMA-01"]
    assert emerg_sc.start_time_min >= arrival_time
    # Must start within 30 minutes if physically possible; verify SLA
    assert emerg_sc.start_time_min <= arrival_time + 30

    # All completed & in-progress cases (start_time <= arrival_time) remain locked
    for prev_sc in baseline_opt.scheduled_cases:
        if prev_sc.start_time_min <= arrival_time:
            assert prev_sc.case_id in new_map
            assert new_map[prev_sc.case_id].start_time_min == prev_sc.start_time_min
            assert new_map[prev_sc.case_id].or_id == prev_sc.or_id

    # Validate full rescheduled scenario including the emergency case
    updated_scenario = scenario.model_copy(update={"cases": [*scenario.cases, emergency_case]})
    validation = validate_schedule(updated_scenario, res.optimization.scheduled_cases)
    assert validation.is_valid, f"Emergency reschedule violations: {validation.violations}"
