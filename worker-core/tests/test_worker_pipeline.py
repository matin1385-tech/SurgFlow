"""End-to-end tests for JobProcessor and SurgFlowWorker RabbitMQ ACK/NACK & DLQ handling."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any
from unittest.mock import MagicMock

from core.data_generator import GeneratorConfig, HospitalDataGenerator
from job_processor import JobProcessor
from job_schemas import JobCompletionEvent, JobMessage, JobStatus, JobType
from worker import SurgFlowWorker
from worker_config import WorkerSettings


@dataclass
class InMemoryMinIO:
    """In-memory double implementing ArtifactStorage for deterministic pipeline tests."""

    objects: dict[tuple[str, str], dict[str, Any]] = field(default_factory=dict)

    def download_json(self, bucket: str, object_key: str) -> dict[str, Any]:
        key = (bucket, object_key)
        if key not in self.objects:
            raise KeyError(f"Object not found: s3://{bucket}/{object_key}")
        return self.objects[key]

    def upload_json(self, bucket: str, object_key: str, payload: dict[str, Any]) -> str:
        self.objects[(bucket, object_key)] = payload
        return object_key


@dataclass
class InMemoryMongoRepo:
    """In-memory double implementing JobRepository."""

    jobs: dict[str, dict[str, Any]] = field(default_factory=dict)
    schedules: dict[str, dict[str, Any]] = field(default_factory=dict)

    def mark_processing(self, job_id: str) -> None:
        self.jobs[job_id] = {"job_id": job_id, "status": JobStatus.PROCESSING.value}

    def mark_completed(
        self,
        job_id: str,
        *,
        kpi_summary: dict[str, Any],
        minio_result_bucket: str,
        minio_result_key: str,
        duration_seconds: float,
    ) -> None:
        self.jobs[job_id] = {
            "job_id": job_id,
            "status": JobStatus.COMPLETED.value,
            "kpi_summary": kpi_summary,
            "minio_result_bucket": minio_result_bucket,
            "minio_result_key": minio_result_key,
            "duration_seconds": duration_seconds,
            "error": None,
        }

    def mark_failed(self, job_id: str, error_message: str) -> None:
        self.jobs[job_id] = {
            "job_id": job_id,
            "status": JobStatus.FAILED.value,
            "error": error_message,
        }

    def record_schedule_metadata(
        self,
        *,
        schedule_id: str,
        job_id: str,
        scenario_id: str,
        minio_bucket: str,
        minio_key: str,
        kpi_summary: dict[str, Any],
    ) -> None:
        self.schedules[schedule_id] = {
            "schedule_id": schedule_id,
            "job_id": job_id,
            "scenario_id": scenario_id,
            "minio_bucket": minio_bucket,
            "minio_key": minio_key,
            "kpi_summary": kpi_summary,
        }


def test_full_event_driven_pipeline_optimize_reschedule_simulate() -> None:
    """Chains OPTIMIZE -> RESCHEDULE (Emergency) -> SIMULATE via MinIO artifacts & MongoDB state."""
    settings = WorkerSettings(solver_default_time_limit_sec=5.0, simulation_default_iterations=100)
    storage = InMemoryMinIO()
    repo = InMemoryMongoRepo()
    processor = JobProcessor(settings=settings, storage=storage, repository=repo)

    # Seed scenario in MinIO
    scenario = HospitalDataGenerator(
        GeneratorConfig(num_ors=4, num_surgeons=10, num_anesthesiologists=3, num_cases=24, seed=101)
    ).generate(scenario_id="scn-pipe-01")
    input_key = f"scenarios/{scenario.scenario_id}.json"
    storage.upload_json(settings.minio_bucket_schedules, input_key, scenario.model_dump(mode="json"))

    # 1. OPTIMIZE
    opt_event = processor.process(
        JobMessage(
            job_id="job-opt-1",
            job_type=JobType.OPTIMIZE,
            scenario_id=scenario.scenario_id,
            minio_input_key=input_key,
            params={"solver_config": {"time_limit_seconds": 5.0}},
        )
    )
    assert opt_event.status == JobStatus.COMPLETED
    assert opt_event.minio_result_bucket == settings.minio_bucket_schedules
    assert opt_event.minio_result_key == "results/job-opt-1.json"
    assert repo.jobs["job-opt-1"]["status"] == "COMPLETED"
    assert "sch-job-opt-1" in repo.schedules
    assert opt_event.kpi_summary["scheduled_count"] > 0

    # 2. RESCHEDULE (1-click Emergency Injection referencing baseline MinIO artifact)
    resched_event = processor.process(
        JobMessage(
            job_id="job-resched-1",
            job_type=JobType.RESCHEDULE,
            scenario_id=scenario.scenario_id,
            minio_input_key=input_key,
            params={
                "baseline_schedule_key": opt_event.minio_result_key,
                "disruption": {
                    "disruption_type": "EMERGENCY",
                    "current_time_min": 600,
                    "specialty": "GENERAL",
                    "max_start_delay_min": 30,
                    "duration_min": 70,
                },
                "reschedule_config": {"solver_config": {"time_limit_seconds": 5.0}},
            },
        )
    )
    assert resched_event.status == JobStatus.COMPLETED
    assert resched_event.minio_result_bucket == settings.minio_bucket_schedules
    assert resched_event.kpi_summary["added_count"] >= 1
    resched_artifact = storage.download_json(settings.minio_bucket_schedules, resched_event.minio_result_key)
    assert any(cid.startswith("EMERG-") for cid in resched_artifact["result"]["added_case_ids"])
    assert repo.jobs["job-resched-1"]["status"] == "COMPLETED"

    # 3. SIMULATE (Monte Carlo on optimized schedule, stored in monte-carlo-reports bucket)
    sim_event = processor.process(
        JobMessage(
            job_id="job-sim-1",
            job_type=JobType.SIMULATE,
            scenario_id=scenario.scenario_id,
            minio_input_key=input_key,
            params={
                "schedule_result_key": opt_event.minio_result_key,
                "simulation_config": {"iterations": 200, "seed": 42},
            },
        )
    )
    assert sim_event.status == JobStatus.COMPLETED
    assert sim_event.minio_result_bucket == settings.minio_bucket_reports
    assert sim_event.minio_result_key == "results/job-sim-1.json"
    assert sim_event.kpi_summary["iterations"] == 200
    assert 0.0 <= sim_event.kpi_summary["overtime_probability_pct"] <= 100.0
    assert (settings.minio_bucket_reports, "results/job-sim-1.json") in storage.objects


def test_worker_acks_valid_message_and_publishes_completion_event() -> None:
    settings = WorkerSettings(solver_default_time_limit_sec=4.0)
    storage = InMemoryMinIO()
    repo = InMemoryMongoRepo()
    scenario = HospitalDataGenerator(
        GeneratorConfig(num_ors=3, num_surgeons=6, num_anesthesiologists=2, num_cases=12, seed=5)
    ).generate(scenario_id="scn-ack-01")
    input_key = f"scenarios/{scenario.scenario_id}.json"
    storage.upload_json(settings.minio_bucket_schedules, input_key, scenario.model_dump(mode="json"))

    processor = JobProcessor(settings=settings, storage=storage, repository=repo)
    worker = SurgFlowWorker(settings=settings, processor=processor)

    channel = MagicMock()
    method = MagicMock(delivery_tag=42, routing_key="optimization_queue")
    body = JobMessage(
        job_id="job-ack-1",
        job_type=JobType.OPTIMIZE,
        scenario_id=scenario.scenario_id,
        minio_input_key=input_key,
    ).model_dump_json().encode("utf-8")

    worker.handle_delivery(channel, method, MagicMock(), body)

    channel.basic_ack.assert_called_once_with(delivery_tag=42)
    channel.basic_nack.assert_not_called()
    channel.basic_publish.assert_called_once()
    pub_kwargs = channel.basic_publish.call_args.kwargs
    assert pub_kwargs["exchange"] == settings.rabbitmq_events_exchange
    published = JobCompletionEvent.model_validate_json(pub_kwargs["body"].decode("utf-8"))
    assert published.job_id == "job-ack-1"
    assert published.status == JobStatus.COMPLETED


def test_worker_nacks_malformed_message_to_dlq() -> None:
    settings = WorkerSettings()
    processor = JobProcessor(settings=settings, storage=InMemoryMinIO(), repository=InMemoryMongoRepo())
    worker = SurgFlowWorker(settings=settings, processor=processor)

    channel = MagicMock()
    method = MagicMock(delivery_tag=99, routing_key="optimization_queue")

    worker.handle_delivery(channel, method, MagicMock(), b"{not valid json")

    channel.basic_nack.assert_called_once_with(delivery_tag=99, requeue=False)
    channel.basic_ack.assert_not_called()
    channel.basic_publish.assert_not_called()


def test_worker_marks_job_failed_on_missing_minio_artifact() -> None:
    settings = WorkerSettings()
    repo = InMemoryMongoRepo()
    processor = JobProcessor(settings=settings, storage=InMemoryMinIO(), repository=repo)
    worker = SurgFlowWorker(settings=settings, processor=processor)

    channel = MagicMock()
    method = MagicMock(delivery_tag=77, routing_key="optimization_queue")
    body = json.dumps(
        {
            "job_id": "job-missing-1",
            "job_type": "OPTIMIZE",
            "scenario_id": "scn-ghost",
            "minio_input_key": "scenarios/does-not-exist.json",
            "params": {},
        }
    ).encode("utf-8")

    worker.handle_delivery(channel, method, MagicMock(), body)

    assert repo.jobs["job-missing-1"]["status"] == "FAILED"
    assert "not found" in repo.jobs["job-missing-1"]["error"].lower()
    channel.basic_ack.assert_called_once_with(delivery_tag=77)
    pub_kwargs = channel.basic_publish.call_args.kwargs
    published = JobCompletionEvent.model_validate_json(pub_kwargs["body"].decode("utf-8"))
    assert published.status == JobStatus.FAILED
