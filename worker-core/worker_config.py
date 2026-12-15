"""Environment-driven configuration for the SurgFlow Python worker."""

from __future__ import annotations

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class WorkerSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # MongoDB
    mongo_uri: str = Field(
        default="mongodb://surgflow_admin:surgflow_secret_change_me@localhost:27017/surgflow?authSource=admin"
    )
    mongo_db: str = Field(default="surgflow")

    # RabbitMQ
    rabbitmq_url: str = Field(default="amqp://surgflow:surgflow_mq_secret_change_me@localhost:5672/")
    rabbitmq_optimization_queue: str = Field(default="optimization_queue")
    rabbitmq_reschedule_queue: str = Field(default="reschedule_queue")
    rabbitmq_simulation_queue: str = Field(default="simulation_queue")
    rabbitmq_events_exchange: str = Field(default="job_events")
    rabbitmq_dlx_exchange: str = Field(default="surgflow.dlx")
    rabbitmq_dlq_name: str = Field(default="surgflow_dead_letter")
    worker_prefetch_count: int = Field(default=1, ge=1, le=16)

    # MinIO (S3-Compatible Object Storage)
    minio_endpoint: str = Field(default="localhost:9000")
    minio_root_user: str = Field(default="surgflow_minio")
    minio_root_password: str = Field(default="surgflow_minio_secret_change_me")
    minio_use_ssl: bool = Field(default=False)
    minio_bucket_schedules: str = Field(default="or-schedules")
    minio_bucket_reports: str = Field(default="monte-carlo-reports")

    # Runtime
    solver_default_time_limit_sec: float = Field(default=15.0, gt=0.0)
    simulation_default_iterations: int = Field(default=500, ge=10)
    log_level: str = Field(default="INFO")
