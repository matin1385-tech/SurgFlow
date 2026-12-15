"""Strongly-typed Pydantic v2 domain models for SurgFlow OR scheduling & optimization."""

from __future__ import annotations

import math
from enum import Enum
from statistics import NormalDist
from typing import Literal

from pydantic import BaseModel, Field, model_validator

_STANDARD_NORMAL = NormalDist(mu=0.0, sigma=1.0)


def minutes_to_hhmm(minutes: int) -> str:
    """Format integer minutes since midnight as HH:MM (supports >= 24h wrap notation)."""
    hours, mins = divmod(minutes, 60)
    return f"{hours:02d}:{mins:02d}"


class Specialty(str, Enum):
    GENERAL = "GENERAL"
    CARDIAC = "CARDIAC"
    ORTHOPEDIC = "ORTHOPEDIC"
    NEURO = "NEURO"


class EquipmentType(str, Enum):
    C_ARM = "C_ARM"
    LAPAROSCOPY_TOWER = "LAPAROSCOPY_TOWER"
    DA_VINCI_ROBOT = "DA_VINCI_ROBOT"


class SolverStatus(str, Enum):
    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE = "INFEASIBLE"
    MODEL_INVALID = "MODEL_INVALID"
    UNKNOWN = "UNKNOWN"


class DisruptionType(str, Enum):
    OVERRUN = "OVERRUN"
    EMERGENCY = "EMERGENCY"


class DurationDistribution(BaseModel):
    """Log-normal surgical duration parameters: X ~ LogNormal(mu, sigma) in minutes."""

    mu: float = Field(..., description="Log-scale location parameter (ln of median minutes)")
    sigma: float = Field(..., gt=0.0, le=1.5, description="Log-scale shape/dispersion parameter")

    @property
    def median_min(self) -> float:
        return math.exp(self.mu)

    @property
    def mean_min(self) -> float:
        return math.exp(self.mu + 0.5 * (self.sigma**2))

    def quantile_min(self, q: float) -> int:
        """Return the integer-rounded q-th quantile (e.g., q=0.75 or q=0.80 for buffered scheduling)."""
        if not (0.0 < q < 1.0):
            raise ValueError(f"Quantile q must be strictly between 0 and 1, got {q}")
        z = _STANDARD_NORMAL.inv_cdf(q)
        return max(15, int(math.ceil(math.exp(self.mu + self.sigma * z))))

    @classmethod
    def from_mean_and_cv(cls, mean_minutes: float, cv: float = 0.25) -> DurationDistribution:
        """Construct log-normal parameters from desired mean duration and coefficient of variation."""
        if mean_minutes <= 0:
            raise ValueError("mean_minutes must be positive")
        if cv <= 0:
            raise ValueError("cv must be positive")
        sigma_sq = math.log(1.0 + cv**2)
        sigma = math.sqrt(sigma_sq)
        mu = math.log(mean_minutes) - 0.5 * sigma_sq
        return cls(mu=round(mu, 6), sigma=round(sigma, 6))


class OperatingRoom(BaseModel):
    id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    specialties: list[Specialty] = Field(..., min_length=1)
    open_time_min: int = Field(default=450, ge=0, le=1440, description="Standard open time (450 = 07:30)")
    close_time_min: int = Field(default=1050, ge=0, le=1440, description="Standard close time (1050 = 17:30)")
    max_overtime_min: int = Field(default=180, ge=0, le=480, description="Hard overtime ceiling in minutes")
    turnover_time_min: int = Field(default=25, ge=0, le=120, description="Mandatory cleaning/sterilization gap")

    @model_validator(mode="after")
    def _validate_hours(self) -> OperatingRoom:
        if self.close_time_min <= self.open_time_min:
            raise ValueError(
                f"OR {self.id}: close_time_min ({self.close_time_min}) must exceed open_time_min ({self.open_time_min})"
            )
        return self

    @property
    def hard_close_time_min(self) -> int:
        return self.close_time_min + self.max_overtime_min

    @property
    def standard_capacity_min(self) -> int:
        return self.close_time_min - self.open_time_min


class Surgeon(BaseModel):
    id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    specialty: Specialty
    shift_start_min: int = Field(default=450, ge=0, le=1440)
    shift_end_min: int = Field(default=1140, ge=0, le=1680)
    max_daily_minutes: int = Field(default=480, ge=60, le=960)
    buffer_time_min: int = Field(default=15, ge=0, le=90, description="Mandatory gap between consecutive surgeries")

    @model_validator(mode="after")
    def _validate_shift(self) -> Surgeon:
        if self.shift_end_min <= self.shift_start_min:
            raise ValueError(f"Surgeon {self.id}: shift_end_min must exceed shift_start_min")
        return self


class Anesthesiologist(BaseModel):
    id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    shift_start_min: int = Field(default=450, ge=0, le=1440)
    shift_end_min: int = Field(default=1170, ge=0, le=1680)
    max_daily_minutes: int = Field(default=540, ge=60, le=960)
    buffer_time_min: int = Field(default=10, ge=0, le=60, description="Mandatory gap between consecutive cases")

    @model_validator(mode="after")
    def _validate_shift(self) -> Anesthesiologist:
        if self.shift_end_min <= self.shift_start_min:
            raise ValueError(f"Anesthesiologist {self.id}: shift_end_min must exceed shift_start_min")
        return self


class EquipmentPool(BaseModel):
    equipment_type: EquipmentType
    total_units: int = Field(..., ge=1, le=50)


class HospitalResources(BaseModel):
    operating_rooms: list[OperatingRoom] = Field(..., min_length=1)
    surgeons: list[Surgeon] = Field(..., min_length=1)
    anesthesiologists: list[Anesthesiologist] = Field(..., min_length=1)
    equipment_pools: list[EquipmentPool] = Field(default_factory=list)
    icu_bed_capacity: int = Field(default=8, ge=1, le=200)
    icu_stay_window_min: int = Field(
        default=240,
        ge=30,
        le=1440,
        description="Post-op ICU bed occupancy window modeled within the scheduling day (minutes)",
    )

    def get_or_map(self) -> dict[str, OperatingRoom]:
        return {room.id: room for room in self.operating_rooms}

    def get_surgeon_map(self) -> dict[str, Surgeon]:
        return {s.id: s for s in self.surgeons}

    def get_anesthesiologist_map(self) -> dict[str, Anesthesiologist]:
        return {a.id: a for a in self.anesthesiologists}

    def get_equipment_capacity(self) -> dict[EquipmentType, int]:
        return {pool.equipment_type: pool.total_units for pool in self.equipment_pools}


class SurgicalCase(BaseModel):
    id: str = Field(..., min_length=1)
    patient_id: str = Field(..., min_length=1)
    procedure_name: str = Field(default="Surgical Procedure")
    priority: int = Field(..., ge=1, le=5, description="1=Routine Elective ... 5=Life-Threatening Emergency")
    specialty: Specialty
    surgeon_id: str = Field(..., min_length=1)
    required_equipment: list[EquipmentType] = Field(default_factory=list)
    requires_icu: bool = Field(default=False)
    estimated_duration_min: int = Field(..., ge=15, le=720)
    duration_dist: DurationDistribution
    is_emergency: bool = Field(default=False)
    arrival_time_min: int | None = Field(default=None, ge=0, le=1440)
    max_wait_min: int | None = Field(default=None, ge=0, le=480)

    def effective_duration(self, quantile: float | None = None) -> int:
        """Return nominal estimated duration or buffered quantile duration (e.g., P75/P80)."""
        if quantile is None:
            return self.estimated_duration_min
        return max(self.estimated_duration_min, self.duration_dist.quantile_min(quantile))


class Scenario(BaseModel):
    scenario_id: str = Field(..., min_length=1)
    name: str = Field(default="Hospital OR Daily Scenario")
    horizon_start_min: int = Field(default=420, ge=0, le=1440, description="Horizon start (420 = 07:00)")
    horizon_end_min: int = Field(default=1260, ge=0, le=1680, description="Horizon end (1260 = 21:00)")
    resources: HospitalResources
    cases: list[SurgicalCase] = Field(..., min_length=1)

    @model_validator(mode="after")
    def _validate_references(self) -> Scenario:
        surgeon_ids = {s.id for s in self.resources.surgeons}
        equip_types = {p.equipment_type for p in self.resources.equipment_pools}
        case_ids: set[str] = set()

        for case in self.cases:
            if case.id in case_ids:
                raise ValueError(f"Duplicate surgical case id: {case.id}")
            case_ids.add(case.id)

            if case.surgeon_id not in surgeon_ids:
                raise ValueError(f"Case {case.id} references unknown surgeon_id '{case.surgeon_id}'")

            for eq in case.required_equipment:
                if eq not in equip_types:
                    raise ValueError(f"Case {case.id} requires equipment '{eq}' not in hospital pools")

        return self


class SolverWeights(BaseModel):
    """Multi-objective penalty weights:
    Z = w1 * Idle + w2 * Overtime + w3 * PriorityUnscheduled + w4 * RescheduleDeviation
    """

    w_idle: int = Field(default=2, ge=0)
    w_overtime: int = Field(default=15, ge=0)
    w_unscheduled: int = Field(default=200, ge=1)
    w_deviation: int = Field(default=5, ge=0)
    room_change_penalty: int = Field(default=40, ge=0)


class SolverConfig(BaseModel):
    time_limit_seconds: float = Field(default=15.0, gt=0.0, le=300.0)
    num_workers: int = Field(default=8, ge=1, le=32)
    weights: SolverWeights = Field(default_factory=SolverWeights)
    duration_quantile: float | None = Field(
        default=None,
        gt=0.5,
        lt=0.99,
        description="Optional quantile (e.g., 0.75 or 0.80) for buffered robust scheduling",
    )


class ScheduledCase(BaseModel):
    case_id: str
    or_id: str
    surgeon_id: str
    anesthesiologist_id: str
    start_time_min: int = Field(..., ge=0)
    end_time_min: int = Field(..., ge=0)
    turnover_end_min: int = Field(..., ge=0)
    duration_min: int = Field(..., ge=1)
    overtime_min: int = Field(default=0, ge=0)
    is_locked: bool = Field(default=False)
    deviation_min: int = Field(default=0, ge=0)

    @property
    def start_hhmm(self) -> str:
        return minutes_to_hhmm(self.start_time_min)

    @property
    def end_hhmm(self) -> str:
        return minutes_to_hhmm(self.end_time_min)


class ScheduleKPIs(BaseModel):
    or_utilization_pct: float = Field(..., ge=0.0)
    total_idle_min: int = Field(..., ge=0)
    total_overtime_min: int = Field(..., ge=0)
    scheduled_count: int = Field(..., ge=0)
    unscheduled_count: int = Field(..., ge=0)
    high_priority_unscheduled_count: int = Field(..., ge=0)
    total_deviation_min: int = Field(default=0, ge=0)
    peak_icu_usage: int = Field(default=0, ge=0)


class OptimizationResult(BaseModel):
    status: SolverStatus
    solve_time_seconds: float = Field(..., ge=0.0)
    objective_value: float | None = None
    scheduled_cases: list[ScheduledCase] = Field(default_factory=list)
    unscheduled_case_ids: list[str] = Field(default_factory=list)
    kpis: ScheduleKPIs


class ConstraintViolation(BaseModel):
    code: str
    severity: Literal["HARD", "SOFT"] = "HARD"
    message: str
    case_ids: list[str] = Field(default_factory=list)
    resource_id: str | None = None


class ValidationResult(BaseModel):
    is_valid: bool
    violations: list[ConstraintViolation] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Dynamic Rescheduling Models
# ---------------------------------------------------------------------------


class OverrunDisruption(BaseModel):
    disruption_type: Literal[DisruptionType.OVERRUN] = DisruptionType.OVERRUN
    current_time_min: int = Field(..., ge=0, le=1440)
    case_id: str = Field(..., min_length=1)
    overrun_minutes: int = Field(..., ge=1, le=360)


class EmergencyDisruption(BaseModel):
    disruption_type: Literal[DisruptionType.EMERGENCY] = DisruptionType.EMERGENCY
    current_time_min: int = Field(..., ge=0, le=1440)
    emergency_case: SurgicalCase
    max_start_delay_min: int = Field(default=30, ge=5, le=120)

    @model_validator(mode="after")
    def _ensure_emergency_flags(self) -> EmergencyDisruption:
        if self.emergency_case.priority != 5:
            raise ValueError("Emergency disruption case must have priority=5")
        return self


class RescheduleConfig(BaseModel):
    freeze_window_min: int = Field(
        default=30,
        ge=0,
        le=120,
        description="Freeze cases starting within next N minutes unless overridden for emergencies",
    )
    allow_freeze_override_for_emergency: bool = Field(default=True)
    solver_config: SolverConfig = Field(default_factory=SolverConfig)


class CaseChangeSummary(BaseModel):
    case_id: str
    change_type: Literal["LOCKED", "UNCHANGED", "MOVED", "BUMPED", "ADDED"]
    previous_or_id: str | None = None
    new_or_id: str | None = None
    previous_start_min: int | None = None
    new_start_min: int | None = None
    delta_start_min: int = 0


class RescheduleResult(BaseModel):
    disruption_type: DisruptionType
    current_time_min: int
    optimization: OptimizationResult
    changes: list[CaseChangeSummary] = Field(default_factory=list)
    locked_case_ids: list[str] = Field(default_factory=list)
    moved_case_ids: list[str] = Field(default_factory=list)
    bumped_case_ids: list[str] = Field(default_factory=list)
    added_case_ids: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Monte Carlo Simulation Models
# ---------------------------------------------------------------------------


class SimulationConfig(BaseModel):
    iterations: int = Field(default=500, ge=10, le=10000)
    on_time_tolerance_min: int = Field(default=10, ge=0, le=60)
    seed: int | None = Field(default=42)


class OrRiskMetrics(BaseModel):
    or_id: str
    overtime_probability_pct: float = Field(..., ge=0.0, le=100.0)
    expected_overtime_min: float = Field(..., ge=0.0)
    p95_overtime_min: float = Field(..., ge=0.0)


class HistogramBin(BaseModel):
    bin_start_min: float
    bin_end_min: float
    count: int


class SimulationResult(BaseModel):
    iterations: int
    overtime_probability_pct: float = Field(..., ge=0.0, le=100.0)
    expected_overtime_min: float = Field(..., ge=0.0)
    p50_overtime_min: float = Field(..., ge=0.0)
    p95_overtime_min: float = Field(..., ge=0.0)
    icu_bottleneck_risk_pct: float = Field(..., ge=0.0, le=100.0)
    expected_peak_icu_beds: float = Field(..., ge=0.0)
    on_time_start_rate_pct: float = Field(..., ge=0.0, le=100.0)
    per_or_metrics: list[OrRiskMetrics] = Field(default_factory=list)
    overtime_histogram: list[HistogramBin] = Field(default_factory=list)
