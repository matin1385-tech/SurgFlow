"""Unit & integration tests for CP-SAT ORSchedulingSolver and constraint validator."""

from __future__ import annotations

from core.data_generator import GeneratorConfig, HospitalDataGenerator
from core.models import (
    Anesthesiologist,
    DurationDistribution,
    EquipmentPool,
    EquipmentType,
    HospitalResources,
    OperatingRoom,
    Scenario,
    SolverConfig,
    SolverStatus,
    Specialty,
    Surgeon,
    SurgicalCase,
)
from core.solver import ORSchedulingSolver
from core.validator import validate_schedule


def test_solver_realistic_hospital_zero_violations() -> None:
    """Full-scale 6-OR, 15-surgeon, 65-case hospital solves with zero hard constraint violations."""
    scenario = HospitalDataGenerator(
        GeneratorConfig(
            num_ors=6,
            num_surgeons=15,
            num_anesthesiologists=4,
            num_cases=65,
            c_arm_units=3,
            icu_bed_capacity=8,
            seed=42,
        )
    ).generate()

    solver = ORSchedulingSolver(SolverConfig(time_limit_seconds=8.0, num_workers=8))
    result = solver.solve(scenario)

    assert result.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    assert result.kpis.scheduled_count > 0
    assert result.kpis.or_utilization_pct > 40.0
    assert result.kpis.peak_icu_usage <= scenario.resources.icu_bed_capacity

    validation = validate_schedule(scenario, result.scheduled_cases)
    assert validation.is_valid, f"Hard constraint violations: {validation.violations}"


def test_solver_enforces_equipment_and_icu_cumulative_capacities() -> None:
    """Tight 1-unit Da Vinci robot and 2-bed ICU bottleneck must never be violated."""
    dist = DurationDistribution.from_mean_and_cv(90.0, 0.2)
    rooms = [
        OperatingRoom(id="OR-1", name="OR 1", specialties=[Specialty.GENERAL], open_time_min=450, close_time_min=1050, turnover_time_min=20),
        OperatingRoom(id="OR-2", name="OR 2", specialties=[Specialty.GENERAL], open_time_min=450, close_time_min=1050, turnover_time_min=20),
        OperatingRoom(id="OR-3", name="OR 3", specialties=[Specialty.GENERAL], open_time_min=450, close_time_min=1050, turnover_time_min=20),
    ]
    surgeons = [
        Surgeon(id=f"S-{i}", name=f"Dr. S{i}", specialty=Specialty.GENERAL, shift_start_min=450, shift_end_min=1140, max_daily_minutes=480, buffer_time_min=15)
        for i in range(1, 5)
    ]
    anesths = [
        Anesthesiologist(id=f"A-{i}", name=f"Dr. A{i}", shift_start_min=450, shift_end_min=1140, max_daily_minutes=540, buffer_time_min=10)
        for i in range(1, 4)
    ]
    cases = [
        SurgicalCase(
            id=f"ROBOT-{i}",
            patient_id=f"P-{i}",
            priority=4,
            specialty=Specialty.GENERAL,
            surgeon_id=f"S-{(i % 4) + 1}",
            required_equipment=[EquipmentType.DA_VINCI_ROBOT],
            requires_icu=True,
            estimated_duration_min=90,
            duration_dist=dist,
        )
        for i in range(6)
    ]
    scenario = Scenario(
        scenario_id="scn-tight-equip-icu",
        resources=HospitalResources(
            operating_rooms=rooms,
            surgeons=surgeons,
            anesthesiologists=anesths,
            equipment_pools=[EquipmentPool(equipment_type=EquipmentType.DA_VINCI_ROBOT, total_units=1)],
            icu_bed_capacity=2,
            icu_stay_window_min=240,
        ),
        cases=cases,
    )

    result = ORSchedulingSolver(SolverConfig(time_limit_seconds=5.0)).solve(scenario)
    assert result.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    assert result.kpis.peak_icu_usage <= 2

    validation = validate_schedule(scenario, result.scheduled_cases)
    assert validation.is_valid, f"Violations: {validation.violations}"


def test_solver_prioritizes_high_acuity_cases_under_scarcity() -> None:
    """When OR capacity only fits 2 cases out of 4, the two priority-4 cases must beat priority-1 cases."""
    dist = DurationDistribution.from_mean_and_cv(120.0, 0.15)
    scenario = Scenario(
        scenario_id="scn-priority",
        resources=HospitalResources(
            operating_rooms=[
                OperatingRoom(
                    id="OR-1",
                    name="OR 1",
                    specialties=[Specialty.GENERAL],
                    open_time_min=480,
                    close_time_min=750,  # 270 mins -> fits 2 x 120m + 20m turnover = 260m
                    max_overtime_min=0,
                    turnover_time_min=20,
                )
            ],
            surgeons=[
                Surgeon(id="S-1", name="Dr. One", specialty=Specialty.GENERAL, shift_start_min=480, shift_end_min=800, max_daily_minutes=480, buffer_time_min=10)
            ],
            anesthesiologists=[
                Anesthesiologist(id="A-1", name="Dr. Anesth", shift_start_min=480, shift_end_min=800, max_daily_minutes=480, buffer_time_min=10)
            ],
            equipment_pools=[],
            icu_bed_capacity=4,
        ),
        cases=[
            SurgicalCase(id="LOW-1", patient_id="P1", priority=1, specialty=Specialty.GENERAL, surgeon_id="S-1", estimated_duration_min=120, duration_dist=dist),
            SurgicalCase(id="LOW-2", patient_id="P2", priority=1, specialty=Specialty.GENERAL, surgeon_id="S-1", estimated_duration_min=120, duration_dist=dist),
            SurgicalCase(id="HIGH-1", patient_id="P3", priority=4, specialty=Specialty.GENERAL, surgeon_id="S-1", estimated_duration_min=120, duration_dist=dist),
            SurgicalCase(id="HIGH-2", patient_id="P4", priority=4, specialty=Specialty.GENERAL, surgeon_id="S-1", estimated_duration_min=120, duration_dist=dist),
        ],
    )

    result = ORSchedulingSolver(SolverConfig(time_limit_seconds=5.0)).solve(scenario)
    assert result.status == SolverStatus.OPTIMAL
    scheduled_ids = {sc.case_id for sc in result.scheduled_cases}
    assert scheduled_ids == {"HIGH-1", "HIGH-2"}
    assert validate_schedule(scenario, result.scheduled_cases).is_valid


def test_buffered_p80_scheduling_uses_quantile_durations() -> None:
    scenario = HospitalDataGenerator(GeneratorConfig(num_ors=4, num_surgeons=8, num_anesthesiologists=3, num_cases=20, seed=9)).generate()
    result = ORSchedulingSolver(SolverConfig(time_limit_seconds=5.0, duration_quantile=0.80)).solve(scenario)

    assert result.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    case_map = {c.id: c for c in scenario.cases}
    for sc in result.scheduled_cases:
        expected_p80 = case_map[sc.case_id].effective_duration(0.80)
        assert sc.duration_min == expected_p80
    assert validate_schedule(scenario, result.scheduled_cases).is_valid


def test_validator_detects_turnover_violation() -> None:
    scenario = HospitalDataGenerator(GeneratorConfig(num_ors=3, num_surgeons=6, num_anesthesiologists=2, num_cases=15, seed=11)).generate()
    result = ORSchedulingSolver(SolverConfig(time_limit_seconds=5.0)).solve(scenario)
    assert len(result.scheduled_cases) >= 2

    # Force two cases in the same OR to overlap
    by_or: dict[str, list] = {}
    for sc in result.scheduled_cases:
        by_or.setdefault(sc.or_id, []).append(sc)
    target_or_cases = next(items for items in by_or.values() if len(items) >= 2)
    tampered = list(result.scheduled_cases)
    idx_second = tampered.index(target_or_cases[1])
    tampered[idx_second] = target_or_cases[1].model_copy(
        update={
            "start_time_min": target_or_cases[0].end_time_min + 5,  # violates 20-30m turnover
            "end_time_min": target_or_cases[0].end_time_min + 5 + target_or_cases[1].duration_min,
        }
    )

    validation = validate_schedule(scenario, tampered)
    assert not validation.is_valid
    assert any(v.code == "OR_OVERLAP_OR_TURNOVER" for v in validation.violations)


def test_solver_high_scale_academic_center_180_cases_zero_violations() -> None:
    """Enterprise 14-OR, 36-surgeon, 180-case academic medical center solves with zero violations."""
    scenario = HospitalDataGenerator(
        GeneratorConfig(
            num_ors=14,
            num_surgeons=36,
            num_anesthesiologists=10,
            num_cases=180,
            c_arm_units=6,
            laparoscopy_units=6,
            da_vinci_units=3,
            icu_bed_capacity=20,
            seed=2026,
        )
    ).generate()

    result = ORSchedulingSolver(SolverConfig(time_limit_seconds=12.0, num_workers=8)).solve(scenario)
    assert result.status in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE)
    assert result.kpis.scheduled_count >= 40
    assert result.kpis.peak_icu_usage <= 20
    validation = validate_schedule(scenario, result.scheduled_cases)
    assert validation.is_valid, f"High-scale violations: {validation.violations}"
