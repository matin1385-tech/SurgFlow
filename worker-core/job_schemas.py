"""RabbitMQ job message contracts and completion event schemas."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


class JobType(str, Enum):
    OPTIMIZE = "OPTIMIZE"
    RESCHEDULE = "RESCHEDULE"
    SIMULATE = "SIMULATE"


class JobStatus(str, Enum):
    QUEUED = "QUEUED"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class JobMessage(BaseModel):
    """Inbound RabbitMQ task payload published by the Next.js BFF."""

    job_id: str = Field(..., min_length=1)
    job_type: JobType
    scenario_id: str = Field(..., min_length=1)
    minio_input_key: str = Field(
        ...,
        min_length=1,
        description="Object key in or-schedules bucket, e.g. scenarios/{scenario_id}.json",
    )
    params: dict[str, Any] = Field(default_factory=dict)


class JobCompletionEvent(BaseModel):
    """Outbound event published to the RabbitMQ `job_events` exchange."""

    job_id: str
    job_type: JobType
    scenario_id: str
    status: JobStatus
    minio_result_bucket: str | None = None
    minio_result_key: str | None = None
    kpi_summary: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    completed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
