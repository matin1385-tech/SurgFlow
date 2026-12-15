"""Unit tests for Pydantic v2 domain models and synthetic hospital data generator."""

from __future__ import annotations

import math
import pytest
from pydantic import ValidationError

from core.data_generator import GeneratorConfig, HospitalDataGenerator, generate_emergency_case
from core.models import (
    DurationDistribution,
    EmergencyDisruption,
    EquipmentType,
    OperatingRoom,
    Specialty,
)


def test_duration_distribution_mean_and_quantiles() -> None:
    dist = DurationDistribution.from_mean_and_cv(mean_minutes=90.0, cv=0.25)
    assert math.isclose(dist.mean_min, 90.0, rel_tol=1e-3)
    assert dist.median_min < dist.mean_min
    p75 = dist.quantile_min(0.75)
    p80 = dist.quantile_min(0.80)
    assert p80 >= p75 >= int(dist.median_min)


def test_operating_room_invalid_hours_rejected() -> None:
    with pytest.raises(ValidationError):
        OperatingRoom(
            id="OR-BAD",
            name="Invalid Room",
            specialties=[Specialty.GENERAL],
            open_time_min=1000,
            close_time_min=900,
        )


def test_generator_produces_expected_hospital_topology() -> None:
    cfg = GeneratorConfig(
        num_ors=6,
        num_surgeons=15,
        num_anesthesiologists=4,
        num_cases=65,
        c_arm_units=3,
        icu_bed_capacity=8,
        seed=123,
    )
    scenario = HospitalDataGenerator(cfg).generate(scenario_id="scn-test-01")

    assert scenario.scenario_id == "scn-test-01"
    assert len(scenario.resources.operating_rooms) == 6
    assert len(scenario.resources.surgeons) == 15
    assert len(scenario.resources.anesthesiologists) == 4
    assert len(scenario.cases) == 65
    assert scenario.resources.icu_bed_capacity == 8
    assert scenario.resources.get_equipment_capacity()[EquipmentType.C_ARM] == 3

    # Deterministic repeatability with identical seed
    scenario_repeat = HospitalDataGenerator(cfg).generate(scenario_id="scn-test-01")
    assert scenario.model_dump() == scenario_repeat.model_dump()


def test_emergency_disruption_requires_priority_5() -> None:
    scenario = HospitalDataGenerator(GeneratorConfig(num_cases=15, seed=7)).generate()
    bad_case = scenario.cases[0].model_copy(update={"priority": 3})
    with pytest.raises(ValidationError):
        EmergencyDisruption(current_time_min=600, emergency_case=bad_case)

    good_emerg = generate_emergency_case(scenario, arrival_time_min=600, specialty=Specialty.GENERAL)
    disruption = EmergencyDisruption(current_time_min=600, emergency_case=good_emerg)
    assert disruption.emergency_case.priority == 5
    assert disruption.max_start_delay_min == 30
