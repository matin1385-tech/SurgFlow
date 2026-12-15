export type Specialty = "GENERAL" | "CARDIAC" | "ORTHOPEDIC" | "NEURO";

export type EquipmentType = "C_ARM" | "LAPAROSCOPY_TOWER" | "DA_VINCI_ROBOT";

export type JobType = "OPTIMIZE" | "RESCHEDULE" | "SIMULATE";

export type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface DurationDistribution {
  mu: number;
  sigma: number;
}

export interface OperatingRoom {
  id: string;
  name: string;
  specialties: Specialty[];
  open_time_min: number;
  close_time_min: number;
  max_overtime_min: number;
  turnover_time_min: number;
}

export interface Surgeon {
  id: string;
  name: string;
  specialty: Specialty;
  shift_start_min: number;
  shift_end_min: number;
  max_daily_minutes: number;
  buffer_time_min: number;
}

export interface Anesthesiologist {
  id: string;
  name: string;
  shift_start_min: number;
  shift_end_min: number;
  max_daily_minutes: number;
  buffer_time_min: number;
}

export interface EquipmentPool {
  equipment_type: EquipmentType;
  total_units: number;
}

export interface HospitalResources {
  operating_rooms: OperatingRoom[];
  surgeons: Surgeon[];
  anesthesiologists: Anesthesiologist[];
  equipment_pools: EquipmentPool[];
  icu_bed_capacity: number;
  icu_stay_window_min: number;
}

export interface SurgicalCase {
  id: string;
  patient_id: string;
  procedure_name: string;
  priority: number;
  specialty: Specialty;
  surgeon_id: string;
  required_equipment: EquipmentType[];
  requires_icu: boolean;
  estimated_duration_min: number;
  duration_dist: DurationDistribution;
  is_emergency: boolean;
  arrival_time_min?: number | null;
  max_wait_min?: number | null;
}

export interface Scenario {
  scenario_id: string;
  name: string;
  horizon_start_min: number;
  horizon_end_min: number;
  resources: HospitalResources;
  cases: SurgicalCase[];
}

export interface ScheduledCase {
  case_id: string;
  or_id: string;
  surgeon_id: string;
  anesthesiologist_id: string;
  start_time_min: number;
  end_time_min: number;
  turnover_end_min: number;
  duration_min: number;
  overtime_min: number;
  is_locked: boolean;
  deviation_min: number;
}

export interface ConstraintViolation {
  code: string;
  severity: "HARD" | "SOFT";
  message: string;
  case_ids: string[];
  resource_id?: string | null;
}

export interface ValidationResult {
  is_valid: boolean;
  violations: ConstraintViolation[];
}

export interface JobMessage {
  job_id: string;
  job_type: JobType;
  scenario_id: string;
  minio_input_key: string;
  params: Record<string, unknown>;
}

export interface JobCompletionEvent {
  job_id: string;
  job_type: JobType;
  scenario_id: string;
  status: JobStatus;
  minio_result_bucket?: string | null;
  minio_result_key?: string | null;
  kpi_summary?: Record<string, unknown>;
  error?: string | null;
  completed_at?: string;
}
