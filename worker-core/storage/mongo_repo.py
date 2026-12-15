"""MongoDB repository for job lifecycle tracking and lightweight KPI persistence."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Protocol

from pymongo import MongoClient

from job_schemas import JobStatus
from worker_config import WorkerSettings

logger = logging.getLogger(__name__)


class JobRepository(Protocol):
    """Protocol for job state persistence (implemented by MongoJobRepository and test doubles)."""

    def mark_processing(self, job_id: str) -> None: ...

    def mark_completed(
        self,
        job_id: str,
        *,
        kpi_summary: dict[str, Any],
        minio_result_bucket: str,
        minio_result_key: str,
        duration_seconds: float,
    ) -> None: ...

    def mark_failed(self, job_id: str, error_message: str) -> None: ...

    def record_schedule_metadata(
        self,
        *,
        schedule_id: str,
        job_id: str,
        scenario_id: str,
        minio_bucket: str,
        minio_key: str,
        kpi_summary: dict[str, Any],
    ) -> None: ...


class MongoJobRepository:
    """PyMongo-backed repository updating `jobs` and `schedules` collections."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._client: MongoClient[dict[str, Any]] = MongoClient(
            settings.mongo_uri,
            serverSelectionTimeoutMS=5000,
        )
        self._db = self._client[settings.mongo_db]
        self._jobs = self._db["jobs"]
        self._schedules = self._db["schedules"]

    def ping(self) -> bool:
        self._client.admin.command("ping")
        return True

    def mark_processing(self, job_id: str) -> None:
        now = datetime.now(timezone.utc)
        self._jobs.update_one(
            {"job_id": job_id},
            {
                "$set": {
                    "status": JobStatus.PROCESSING.value,
                    "started_at": now,
                    "updated_at": now,
                }
            },
            upsert=True,
        )

    def mark_completed(
        self,
        job_id: str,
        *,
        kpi_summary: dict[str, Any],
        minio_result_bucket: str,
        minio_result_key: str,
        duration_seconds: float,
    ) -> None:
        now = datetime.now(timezone.utc)
        self._jobs.update_one(
            {"job_id": job_id},
            {
                "$set": {
                    "status": JobStatus.COMPLETED.value,
                    "kpi_summary": kpi_summary,
                    "minio_result_bucket": minio_result_bucket,
                    "minio_result_key": minio_result_key,
                    "duration_seconds": round(duration_seconds, 4),
                    "completed_at": now,
                    "updated_at": now,
                    "error": None,
                }
            },
            upsert=True,
        )

    def mark_failed(self, job_id: str, error_message: str) -> None:
        now = datetime.now(timezone.utc)
        self._jobs.update_one(
            {"job_id": job_id},
            {
                "$set": {
                    "status": JobStatus.FAILED.value,
                    "error": error_message,
                    "completed_at": now,
                    "updated_at": now,
                }
            },
            upsert=True,
        )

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
        now = datetime.now(timezone.utc)
        self._schedules.update_one(
            {"schedule_id": schedule_id},
            {
                "$set": {
                    "schedule_id": schedule_id,
                    "job_id": job_id,
                    "scenario_id": scenario_id,
                    "minio_bucket": minio_bucket,
                    "minio_key": minio_key,
                    "kpi_summary": kpi_summary,
                    "updated_at": now,
                },
                "$setOnInsert": {"created_at": now},
            },
            upsert=True,
        )

    def close(self) -> None:
        self._client.close()
