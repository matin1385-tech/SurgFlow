"""Parameterized synthetic hospital environment & surgical backlog generator."""

from __future__ import annotations

import random
import uuid
from dataclasses import dataclass

from pydantic import BaseModel, Field

from core.models import (
    Anesthesiologist,
    DurationDistribution,
    EquipmentPool,
    EquipmentType,
    HospitalResources,
    OperatingRoom,
    Scenario,
    ScheduledCase,
    Specialty,
    Surgeon,
    SurgicalCase,
)


@dataclass(frozen=True)
class _ProcedureTemplate:
    name: str
    specialty: Specialty
    mean_min: int
    cv: float
    equipment: tuple[EquipmentType, ...]
    icu_prob: float
    priority_weights: tuple[float, float, float, float]  # weights for priority 1..4


_PROCEDURE_CATALOG: dict[Specialty, list[_ProcedureTemplate]] = {
    Specialty.GENERAL: [
        _ProcedureTemplate(
            name="Laparoscopic Cholecystectomy",
            specialty=Specialty.GENERAL,
            mean_min=65,
            cv=0.22,
            equipment=(EquipmentType.LAPAROSCOPY_TOWER,),
            icu_prob=0.05,
            priority_weights=(0.35, 0.35, 0.20, 0.10),
        ),
        _ProcedureTemplate(
            name="Inguinal Hernia Repair",
            specialty=Specialty.GENERAL,
            mean_min=55,
            cv=0.20,
            equipment=(),
            icu_prob=0.02,
            priority_weights=(0.45, 0.35, 0.15, 0.05),
        ),
        _ProcedureTemplate(
            name="Robotic Colectomy",
            specialty=Specialty.GENERAL,
            mean_min=140,
            cv=0.26,
            equipment=(EquipmentType.DA_VINCI_ROBOT,),
            icu_prob=0.35,
            priority_weights=(0.10, 0.25, 0.40, 0.25),
        ),
        _ProcedureTemplate(
            name="Laparoscopic Appendectomy",
            specialty=Specialty.GENERAL,
            mean_min=50,
            cv=0.24,
            equipment=(EquipmentType.LAPAROSCOPY_TOWER,),
            icu_prob=0.05,
            priority_weights=(0.10, 0.20, 0.40, 0.30),
        ),
        _ProcedureTemplate(
            name="Whipple Pancreaticoduodenectomy",
            specialty=Specialty.GENERAL,
            mean_min=230,
            cv=0.28,
            equipment=(),
            icu_prob=0.90,
            priority_weights=(0.05, 0.15, 0.35, 0.45),
        ),
        _ProcedureTemplate(
            name="Robotic Gastrectomy",
            specialty=Specialty.GENERAL,
            mean_min=160,
            cv=0.25,
            equipment=(EquipmentType.DA_VINCI_ROBOT,),
            icu_prob=0.55,
            priority_weights=(0.05, 0.20, 0.45, 0.30),
        ),
        _ProcedureTemplate(
            name="Thyroidectomy",
            specialty=Specialty.GENERAL,
            mean_min=85,
            cv=0.19,
            equipment=(),
            icu_prob=0.08,
            priority_weights=(0.30, 0.35, 0.25, 0.10),
        ),
    ],
    Specialty.CARDIAC: [
        _ProcedureTemplate(
            name="Coronary Artery Bypass (CABG)",
            specialty=Specialty.CARDIAC,
            mean_min=195,
            cv=0.25,
            equipment=(),
            icu_prob=0.95,
            priority_weights=(0.05, 0.15, 0.40, 0.40),
        ),
        _ProcedureTemplate(
            name="Aortic Valve Replacement",
            specialty=Specialty.CARDIAC,
            mean_min=175,
            cv=0.24,
            equipment=(),
            icu_prob=0.90,
            priority_weights=(0.05, 0.20, 0.40, 0.35),
        ),
        _ProcedureTemplate(
            name="Mitral Valve Repair",
            specialty=Specialty.CARDIAC,
            mean_min=185,
            cv=0.26,
            equipment=(),
            icu_prob=0.92,
            priority_weights=(0.05, 0.20, 0.35, 0.40),
        ),
        _ProcedureTemplate(
            name="Transcatheter Aortic Valve (TAVR)",
            specialty=Specialty.CARDIAC,
            mean_min=95,
            cv=0.21,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.45,
            priority_weights=(0.10, 0.25, 0.35, 0.30),
        ),
        _ProcedureTemplate(
            name="Pacemaker Implantation",
            specialty=Specialty.CARDIAC,
            mean_min=70,
            cv=0.18,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.15,
            priority_weights=(0.20, 0.35, 0.30, 0.15),
        ),
    ],
    Specialty.ORTHOPEDIC: [
        _ProcedureTemplate(
            name="Total Knee Arthroplasty",
            specialty=Specialty.ORTHOPEDIC,
            mean_min=100,
            cv=0.20,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.05,
            priority_weights=(0.35, 0.40, 0.20, 0.05),
        ),
        _ProcedureTemplate(
            name="Total Hip Replacement",
            specialty=Specialty.ORTHOPEDIC,
            mean_min=110,
            cv=0.22,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.10,
            priority_weights=(0.30, 0.40, 0.25, 0.05),
        ),
        _ProcedureTemplate(
            name="Lumbar Spinal Fusion",
            specialty=Specialty.ORTHOPEDIC,
            mean_min=155,
            cv=0.27,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.45,
            priority_weights=(0.10, 0.25, 0.40, 0.25),
        ),
        _ProcedureTemplate(
            name="Rotator Cuff Arthroscopy",
            specialty=Specialty.ORTHOPEDIC,
            mean_min=75,
            cv=0.19,
            equipment=(EquipmentType.LAPAROSCOPY_TOWER,),
            icu_prob=0.02,
            priority_weights=(0.45, 0.35, 0.15, 0.05),
        ),
        _ProcedureTemplate(
            name="Femoral Fracture ORIF",
            specialty=Specialty.ORTHOPEDIC,
            mean_min=120,
            cv=0.24,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.20,
            priority_weights=(0.05, 0.15, 0.40, 0.40),
        ),
        _ProcedureTemplate(
            name="ACL Reconstruction",
            specialty=Specialty.ORTHOPEDIC,
            mean_min=80,
            cv=0.18,
            equipment=(),
            icu_prob=0.02,
            priority_weights=(0.45, 0.35, 0.15, 0.05),
        ),
    ],
    Specialty.NEURO: [
        _ProcedureTemplate(
            name="Tumor Craniotomy",
            specialty=Specialty.NEURO,
            mean_min=185,
            cv=0.28,
            equipment=(),
            icu_prob=0.90,
            priority_weights=(0.05, 0.15, 0.35, 0.45),
        ),
        _ProcedureTemplate(
            name="Cerebral Aneurysm Clipping",
            specialty=Specialty.NEURO,
            mean_min=205,
            cv=0.30,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.95,
            priority_weights=(0.05, 0.10, 0.35, 0.50),
        ),
        _ProcedureTemplate(
            name="Deep Brain Stimulation Implant",
            specialty=Specialty.NEURO,
            mean_min=140,
            cv=0.22,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.50,
            priority_weights=(0.15, 0.30, 0.35, 0.20),
        ),
        _ProcedureTemplate(
            name="Lumbar Microdiscectomy",
            specialty=Specialty.NEURO,
            mean_min=90,
            cv=0.22,
            equipment=(EquipmentType.C_ARM,),
            icu_prob=0.15,
            priority_weights=(0.25, 0.35, 0.25, 0.15),
        ),
        _ProcedureTemplate(
            name="VP Shunt Placement",
            specialty=Specialty.NEURO,
            mean_min=70,
            cv=0.20,
            equipment=(),
            icu_prob=0.40,
            priority_weights=(0.10, 0.25, 0.35, 0.30),
        ),
    ],
}

_SURGEON_LAST_NAMES = [
    "Patel", "Chen", "Kowalski", "Alvarez", "Okafor",
    "Lindqvist", "Haddad", "Tanaka", "Bianchi", "Morales",
    "Singh", "Richter", "Khoury", "Novak", "Mercer",
    "Farahani", "Dubois", "Sato", "Vargas", "Ebrahim",
]

_ANESTH_LAST_NAMES = [
    "Kim", "Rossi", "Brooks", "Nair", "Gomez", "Fischer", "Hassan", "Park",
]


class GeneratorConfig(BaseModel):
    num_ors: int = Field(default=10, ge=2, le=30)
    num_surgeons: int = Field(default=28, ge=4, le=120)
    num_anesthesiologists: int = Field(default=8, ge=2, le=50)
    num_cases: int = Field(default=140, ge=5, le=500)
    c_arm_units: int = Field(default=5, ge=1, le=30)
    laparoscopy_units: int = Field(default=5, ge=1, le=30)
    da_vinci_units: int = Field(default=2, ge=1, le=15)
    icu_bed_capacity: int = Field(default=14, ge=2, le=150)
    icu_stay_window_min: int = Field(default=240, ge=60, le=720)
    or_open_time_min: int = Field(default=450, ge=360, le=600)   # 07:30
    or_close_time_min: int = Field(default=1050, ge=840, le=1260)  # 17:30
    or_max_overtime_min: int = Field(default=180, ge=0, le=300)    # up to 20:30
    seed: int | None = Field(default=42)
    scenario_name: str = Field(default="Metro Academic Medical Center — Regional OR Schedule")


class HospitalDataGenerator:
    """Deterministic parameterized generator for realistic hospital OR scheduling scenarios."""

    def __init__(self, config: GeneratorConfig | None = None) -> None:
        self.config = config or GeneratorConfig()

    def generate(self, scenario_id: str | None = None) -> Scenario:
        rng = random.Random(self.config.seed)
        sid = scenario_id or f"scn-{uuid.uuid4().hex[:10]}"

        operating_rooms = self._build_operating_rooms(rng)
        surgeons = self._build_surgeons(rng)
        anesthesiologists = self._build_anesthesiologists(rng)
        equipment_pools = [
            EquipmentPool(equipment_type=EquipmentType.C_ARM, total_units=self.config.c_arm_units),
            EquipmentPool(equipment_type=EquipmentType.LAPAROSCOPY_TOWER, total_units=self.config.laparoscopy_units),
            EquipmentPool(equipment_type=EquipmentType.DA_VINCI_ROBOT, total_units=self.config.da_vinci_units),
        ]

        resources = HospitalResources(
            operating_rooms=operating_rooms,
            surgeons=surgeons,
            anesthesiologists=anesthesiologists,
            equipment_pools=equipment_pools,
            icu_bed_capacity=self.config.icu_bed_capacity,
            icu_stay_window_min=self.config.icu_stay_window_min,
        )

        cases = self._build_cases(rng, surgeons)

        return Scenario(
            scenario_id=sid,
            name=self.config.scenario_name,
            horizon_start_min=max(0, self.config.or_open_time_min - 30),
            horizon_end_min=self.config.or_close_time_min + self.config.or_max_overtime_min + 30,
            resources=resources,
            cases=cases,
        )

    def _build_operating_rooms(self, rng: random.Random) -> list[OperatingRoom]:
        # Structured specialty templates ensuring full multi-specialty coverage & backup rooms
        specialty_profiles: list[list[Specialty]] = [
            [Specialty.GENERAL, Specialty.ORTHOPEDIC],
            [Specialty.GENERAL, Specialty.CARDIAC],
            [Specialty.ORTHOPEDIC, Specialty.NEURO],
            [Specialty.CARDIAC, Specialty.GENERAL],
            [Specialty.NEURO, Specialty.ORTHOPEDIC],
            [Specialty.GENERAL, Specialty.ORTHOPEDIC, Specialty.NEURO],
        ]

        rooms: list[OperatingRoom] = []
        for idx in range(self.config.num_ors):
            specs = specialty_profiles[idx % len(specialty_profiles)]
            turnover = rng.choice([20, 25, 30])
            rooms.append(
                OperatingRoom(
                    id=f"OR-{idx + 1}",
                    name=f"Operating Room {idx + 1}",
                    specialties=specs,
                    open_time_min=self.config.or_open_time_min,
                    close_time_min=self.config.or_close_time_min,
                    max_overtime_min=self.config.or_max_overtime_min,
                    turnover_time_min=turnover,
                )
            )
        return rooms

    def _build_surgeons(self, rng: random.Random) -> list[Surgeon]:
        specialties = list(Specialty)
        surgeons: list[Surgeon] = []
        for idx in range(self.config.num_surgeons):
            spec = specialties[idx % len(specialties)]
            last_name = _SURGEON_LAST_NAMES[idx % len(_SURGEON_LAST_NAMES)]
            suffix = f" #{idx // len(_SURGEON_LAST_NAMES) + 1}" if idx >= len(_SURGEON_LAST_NAMES) else ""
            # Staggered shift patterns (early morning vs standard full day)
            shift_start = self.config.or_open_time_min + rng.choice([0, 0, 30, 60])
            shift_end = min(
                self.config.or_close_time_min + self.config.or_max_overtime_min,
                shift_start + rng.choice([540, 600, 660]),
            )
            surgeons.append(
                Surgeon(
                    id=f"SURG-{idx + 1:02d}",
                    name=f"Dr. {last_name}{suffix}",
                    specialty=spec,
                    shift_start_min=shift_start,
                    shift_end_min=shift_end,
                    max_daily_minutes=rng.choice([420, 480, 540]),
                    buffer_time_min=rng.choice([10, 15, 20]),
                )
            )
        return surgeons

    def _build_anesthesiologists(self, rng: random.Random) -> list[Anesthesiologist]:
        anesths: list[Anesthesiologist] = []
        for idx in range(self.config.num_anesthesiologists):
            last_name = _ANESTH_LAST_NAMES[idx % len(_ANESTH_LAST_NAMES)]
            suffix = f" #{idx // len(_ANESTH_LAST_NAMES) + 1}" if idx >= len(_ANESTH_LAST_NAMES) else ""
            anesths.append(
                Anesthesiologist(
                    id=f"ANES-{idx + 1:02d}",
                    name=f"Dr. {last_name}{suffix}",
                    shift_start_min=self.config.or_open_time_min,
                    shift_end_min=self.config.or_close_time_min + self.config.or_max_overtime_min,
                    max_daily_minutes=600,
                    buffer_time_min=10,
                )
            )
        return anesths

    def _build_cases(self, rng: random.Random, surgeons: list[Surgeon]) -> list[SurgicalCase]:
        surgeons_by_spec: dict[Specialty, list[Surgeon]] = {s: [] for s in Specialty}
        for surg in surgeons:
            surgeons_by_spec[surg.specialty].append(surg)

        # Weighted specialty distribution reflecting typical tertiary hospital volume
        spec_choices = [Specialty.GENERAL, Specialty.ORTHOPEDIC, Specialty.CARDIAC, Specialty.NEURO]
        spec_weights = [0.35, 0.30, 0.18, 0.17]

        cases: list[SurgicalCase] = []
        for idx in range(self.config.num_cases):
            spec = rng.choices(spec_choices, weights=spec_weights, k=1)[0]
            template = rng.choice(_PROCEDURE_CATALOG[spec])
            surgeon = rng.choice(surgeons_by_spec[spec])

            # Slight per-case mean jitter (±15%) around procedure template mean
            jittered_mean = max(30, int(round(template.mean_min * rng.uniform(0.85, 1.15) / 5.0) * 5))
            dist = DurationDistribution.from_mean_and_cv(mean_minutes=float(jittered_mean), cv=template.cv)
            priority = rng.choices([1, 2, 3, 4], weights=template.priority_weights, k=1)[0]
            requires_icu = rng.random() < template.icu_prob

            cases.append(
                SurgicalCase(
                    id=f"CASE-{idx + 1:03d}",
                    patient_id=f"PAT-{1000 + idx}",
                    procedure_name=template.name,
                    priority=priority,
                    specialty=spec,
                    surgeon_id=surgeon.id,
                    required_equipment=list(template.equipment),
                    requires_icu=requires_icu,
                    estimated_duration_min=jittered_mean,
                    duration_dist=dist,
                    is_emergency=False,
                )
            )
        return cases


def generate_emergency_case(
    scenario: Scenario,
    arrival_time_min: int,
    specialty: Specialty | None = None,
    max_wait_min: int = 30,
    duration_min: int = 90,
    requires_icu: bool = True,
    case_id: str | None = None,
    current_schedule: list[ScheduledCase] | None = None,
) -> SurgicalCase:
    """Create a realistic Priority-5 life-threatening emergency case compatible with the scenario.

    When `current_schedule` is supplied, prefers an on-call surgeon of the requested specialty
    who is not locked in an in-progress surgery during [arrival_time_min, arrival_time_min + max_wait_min].
    """
    target_spec = specialty or Specialty.GENERAL
    eligible_surgeons = [
        s
        for s in scenario.resources.surgeons
        if s.specialty == target_spec
        and s.shift_start_min <= arrival_time_min + max_wait_min
        and s.shift_end_min >= arrival_time_min + duration_min
    ]
    if not eligible_surgeons:
        eligible_surgeons = [s for s in scenario.resources.surgeons if s.specialty == target_spec]
    if not eligible_surgeons:
        eligible_surgeons = list(scenario.resources.surgeons)

    surgeon = eligible_surgeons[0]
    if current_schedule:
        # Filter out surgeons currently locked in an in-progress surgery overlapping the emergency start window
        def _earliest_free(surg: Surgeon) -> int:
            busy_ends = [
                sc.end_time_min + surg.buffer_time_min
                for sc in current_schedule
                if sc.surgeon_id == surg.id and sc.start_time_min <= arrival_time_min
            ]
            return max([arrival_time_min, *busy_ends])

        eligible_surgeons.sort(key=_earliest_free)
        surgeon = eligible_surgeons[0]

    dist = DurationDistribution.from_mean_and_cv(mean_minutes=float(duration_min), cv=0.30)

    return SurgicalCase(
        id=case_id or f"EMERG-{uuid.uuid4().hex[:6].upper()}",
        patient_id=f"PAT-EMERG-{uuid.uuid4().hex[:4].upper()}",
        procedure_name=f"Emergency {surgeon.specialty.value.title()} Intervention",
        priority=5,
        specialty=surgeon.specialty,
        surgeon_id=surgeon.id,
        required_equipment=[],
        requires_icu=requires_icu,
        estimated_duration_min=duration_min,
        duration_dist=dist,
        is_emergency=True,
        arrival_time_min=arrival_time_min,
        max_wait_min=max_wait_min,
    )
