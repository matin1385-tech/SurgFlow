"""Decoupled job orchestration processor for OPTIMIZE, RESCHEDULE, and SIMULATE tasks."""

from __future__ import annotations

import logging
import time
from typing import Any

from core.data_generator import generate_emergency_case
from core.models import (
    DisruptionType,
    EmergencyDisruption,
    OverrunDisruption,
    RescheduleConfig,
    Scenario,
    ScheduledCase,
    SimulationConfig,
    SolverConfig,
    Specialty,
)
from core.rescheduler import DynamicRescheduler
from core.simulator import MonteCarloSimulator
from core.solver import ORSchedulingSolver
from job_schemas import JobCompletionEvent, JobMessage, JobStatus, JobType
from storage.minio_client import ArtifactStorage
from storage.mongo_repo import JobRepository
from worker_config import WorkerSettings

logger = logging.getLogger(__name__)


class JobProcessor:
    """Executes asynchronous optimization, rescheduling, and simulation jobs end-to-end."""

    def __init__(
        self,
        settings: WorkerSettings,
        storage: ArtifactStorage,
        repository: JobRepository,
    ) -> None:
        self._settings = settings
        self._storage = storage
        self._repo = repository

    def process(self, message: JobMessage) -> JobCompletionEvent:
        t0 = time.perf_counter()
        self._repo.mark_processing(message.job_id)
        logger.info(
            "Processing job_id=%s type=%s scenario_id=%s",
            message.job_id,
            message.job_type.value,
            message.scenario_id,
        )

        try:
            if message.job_type == JobType.OPTIMIZE:
                return self._run_optimize(message, t0)
            if message.job_type == JobType.RESCHEDULE:
                return self._run_reschedule(message, t0)
            if message.job_type == JobType.SIMULATE:
                return self._run_simulate(message, t0)
            raise ValueError(f"Unsupported job_type: {message.job_type}")
        except Exception as exc:
            logger.exception("Job failed: job_id=%s error=%s", message.job_id, exc)
            self._repo.mark_failed(message.job_id, str(exc))
            return JobCompletionEvent(
                job_id=message.job_id,
                job_type=message.job_type,
                scenario_id=message.scenario_id,
                status=JobStatus.FAILED,
                error=str(exc),
            )

    def _load_scenario(self, minio_input_key: str) -> Scenario:
        raw = self._storage.download_json(self._settings.minio_bucket_schedules, minio_input_key)
        return Scenario.model_validate(raw)

    def _load_scheduled_cases(self, params: dict[str, Any], key_field: str) -> list[ScheduledCase]:
        """Load baseline/target scheduled cases either from a MinIO artifact key or inline payload."""
        artifact_key = params.get(key_field)
        if artifact_key:
            payload = self._storage.download_json(self._settings.minio_bucket_schedules, artifact_key)
            # Support wrapper shapes:
            #   {"result": {"scheduled_cases": [...]}}
            #   {"result": {"optimization": {"scheduled_cases": [...]}}}
            #   {"scheduled_cases": [...]}
            result_obj = payload.get("result", payload)
            if "optimization" in result_obj and isinstance(result_obj["optimization"], dict):
                raw_cases = result_obj["optimization"].get("scheduled_cases", [])
            else:
                raw_cases = result_obj.get("scheduled_cases", [])
            return [ScheduledCase.model_validate(item) for item in raw_cases]

        inline = params.get("scheduled_cases") or params.get("current_schedule")
        if inline is not None:
            return [ScheduledCase.model_validate(item) for item in inline]

        raise ValueError(
            f"Missing schedule reference: provide '{key_field}' or inline 'scheduled_cases' in params."
        )

    def _run_optimize(self, message: JobMessage, t0: float) -> JobCompletionEvent:
        scenario = self._load_scenario(message.minio_input_key)
        solver_params = dict(message.params.get("solver_config", {}))
        solver_params.setdefault("time_limit_seconds", self._settings.solver_default_time_limit_sec)
        solver_cfg = SolverConfig.model_validate(solver_params)

        opt_result = ORSchedulingSolver(solver_cfg).solve(scenario)

        result_bucket = self._settings.minio_bucket_schedules
        result_key = f"results/{message.job_id}.json"
        artifact = {
            "job_id": message.job_id,
            "job_type": message.job_type.value,
            "scenario_id": message.scenario_id,
            "solver_config": solver_cfg.model_dump(mode="json"),
            "result": opt_result.model_dump(mode="json"),
        }
        self._storage.upload_json(result_bucket, result_key, artifact)

        kpi_summary = {
            **opt_result.kpis.model_dump(mode="json"),
            "solver_status": opt_result.status.value,
            "solve_time_seconds": opt_result.solve_time_seconds,
        }
        elapsed = time.perf_counter() - t0
        self._repo.mark_completed(
            message.job_id,
            kpi_summary=kpi_summary,
            minio_result_bucket=result_bucket,
            minio_result_key=result_key,
            duration_seconds=elapsed,
        )
        self._repo.record_schedule_metadata(
            schedule_id=f"sch-{message.job_id}",
            job_id=message.job_id,
            scenario_id=message.scenario_id,
            minio_bucket=result_bucket,
            minio_key=result_key,
            kpi_summary=kpi_summary,
        )

        return JobCompletionEvent(
            job_id=message.job_id,
            job_type=message.job_type,
            scenario_id=message.scenario_id,
            status=JobStatus.COMPLETED,
            minio_result_bucket=result_bucket,
            minio_result_key=result_key,
            kpi_summary=kpi_summary,
        )

    def _run_reschedule(self, message: JobMessage, t0: float) -> JobCompletionEvent:
        scenario = self._load_scenario(message.minio_input_key)
        current_schedule = self._load_scheduled_cases(message.params, key_field="baseline_schedule_key")

        resched_cfg_raw = dict(message.params.get("reschedule_config", {}))
        solver_cfg_raw = dict(resched_cfg_raw.get("solver_config", {}))
        solver_cfg_raw.setdefault("time_limit_seconds", self._settings.solver_default_time_limit_sec)
        resched_cfg_raw["solver_config"] = solver_cfg_raw
        resched_cfg = RescheduleConfig.model_validate(resched_cfg_raw)

        disruption_raw = dict(message.params.get("disruption", {}))
        d_type = DisruptionType(disruption_raw.get("disruption_type", ""))
        rescheduler = DynamicRescheduler(resched_cfg)

        if d_type == DisruptionType.OVERRUN:
            disruption = OverrunDisruption.model_validate(disruption_raw)
            resched_result = rescheduler.handle_overrun(scenario, current_schedule, disruption)
        elif d_type == DisruptionType.EMERGENCY:
            # Allow 1-click UI emergency injection without specifying a full SurgicalCase body
            if "emergency_case" not in disruption_raw or disruption_raw["emergency_case"] is None:
                arrival = int(disruption_raw["current_time_min"])
                spec_val = disruption_raw.get("specialty")
                spec = Specialty(spec_val) if spec_val else Specialty.GENERAL
                emerg_case = generate_emergency_case(
                    scenario=scenario,
                    arrival_time_min=arrival,
                    specialty=spec,
                    max_wait_min=int(disruption_raw.get("max_start_delay_min", 30)),
                    duration_min=int(disruption_raw.get("duration_min", 75)),
                    requires_icu=bool(disruption_raw.get("requires_icu", True)),
                    current_schedule=current_schedule,
                )
                disruption_raw["emergency_case"] = emerg_case.model_dump(mode="json")

            disruption = EmergencyDisruption.model_validate(disruption_raw)
            resched_result = rescheduler.handle_emergency(scenario, current_schedule, disruption)
        else:
            raise ValueError(f"Unsupported disruption_type: {d_type}")

        result_bucket = self._settings.minio_bucket_schedules
        result_key = f"results/{message.job_id}.json"
        artifact = {
            "job_id": message.job_id,
            "job_type": message.job_type.value,
            "scenario_id": message.scenario_id,
            "result": resched_result.model_dump(mode="json"),
        }
        self._storage.upload_json(result_bucket, result_key, artifact)

        kpi_summary = {
            **resched_result.optimization.kpis.model_dump(mode="json"),
            "solver_status": resched_result.optimization.status.value,
            "disruption_type": resched_result.disruption_type.value,
            "locked_count": len(resched_result.locked_case_ids),
            "moved_count": len(resched_result.moved_case_ids),
            "bumped_count": len(resched_result.bumped_case_ids),
            "added_count": len(resched_result.added_case_ids),
        }
        elapsed = time.perf_counter() - t0
        self._repo.mark_completed(
            message.job_id,
            kpi_summary=kpi_summary,
            minio_result_bucket=result_bucket,
            minio_result_key=result_key,
            duration_seconds=elapsed,
        )
        self._repo.record_schedule_metadata(
            schedule_id=f"sch-{message.job_id}",
            job_id=message.job_id,
            scenario_id=message.scenario_id,
            minio_bucket=result_bucket,
            minio_key=result_key,
            kpi_summary=kpi_summary,
        )

        return JobCompletionEvent(
            job_id=message.job_id,
            job_type=message.job_type,
            scenario_id=message.scenario_id,
            status=JobStatus.COMPLETED,
            minio_result_bucket=result_bucket,
            minio_result_key=result_key,
            kpi_summary=kpi_summary,
        )

    def _run_simulate(self, message: JobMessage, t0: float) -> JobCompletionEvent:
        scenario = self._load_scenario(message.minio_input_key)
        scheduled_cases = self._load_scheduled_cases(message.params, key_field="schedule_result_key")

        sim_params = dict(message.params.get("simulation_config", {}))
        sim_params.setdefault("iterations", self._settings.simulation_default_iterations)
        sim_cfg = SimulationConfig.model_validate(sim_params)

        sim_result = MonteCarloSimulator(sim_cfg).run(scenario, scheduled_cases)

        result_bucket = self._settings.minio_bucket_reports
        result_key = f"results/{message.job_id}.json"
        artifact = {
            "job_id": message.job_id,
            "job_type": message.job_type.value,
            "scenario_id": message.scenario_id,
            "simulation_config": sim_cfg.model_dump(mode="json"),
            "result": sim_result.model_dump(mode="json"),
        }
        self._storage.upload_json(result_bucket, result_key, artifact)

        kpi_summary = {
            "iterations": sim_result.iterations,
            "overtime_probability_pct": sim_result.overtime_probability_pct,
            "expected_overtime_min": sim_result.expected_overtime_min,
            "p95_overtime_min": sim_result.p95_overtime_min,
            "icu_bottleneck_risk_pct": sim_result.icu_bottleneck_risk_pct,
            "on_time_start_rate_pct": sim_result.on_time_start_rate_pct,
        }
        elapsed = time.perf_counter() - t0
        self._repo.mark_completed(
            message.job_id,
            kpi_summary=kpi_summary,
            minio_result_bucket=result_bucket,
            minio_result_key=result_key,
            duration_seconds=elapsed,
        )

        return JobCompletionEvent(
            job_id=message.job_id,
            job_type=message.job_type,
            scenario_id=message.scenario_id,
            status=JobStatus.COMPLETED,
            minio_result_bucket=result_bucket,
            minio_result_key=result_key,
            kpi_summary=kpi_summary,
        )
