"""MinIO S3-compatible object storage adapter for scenarios, schedules, and simulation reports."""

from __future__ import annotations

import io
import json
import logging
from typing import Any, Protocol

from minio import Minio

from worker_config import WorkerSettings

logger = logging.getLogger(__name__)


class ArtifactStorage(Protocol):
    """Protocol for JSON artifact storage (implemented by MinIOStorageClient and test doubles)."""

    def download_json(self, bucket: str, object_key: str) -> dict[str, Any]: ...

    def upload_json(self, bucket: str, object_key: str, payload: dict[str, Any]) -> str: ...


class MinIOStorageClient:
    """Production MinIO client with automatic bucket bootstrap and JSON serialization."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._settings = settings
        self._client = Minio(
            endpoint=settings.minio_endpoint,
            access_key=settings.minio_root_user,
            secret_key=settings.minio_root_password,
            secure=settings.minio_use_ssl,
        )

    def ensure_buckets(self) -> None:
        """Ensure required buckets exist before consuming jobs."""
        for bucket in (
            self._settings.minio_bucket_schedules,
            self._settings.minio_bucket_reports,
        ):
            if not self._client.bucket_exists(bucket):
                self._client.make_bucket(bucket)
                logger.info("Created missing MinIO bucket: %s", bucket)

    def download_json(self, bucket: str, object_key: str) -> dict[str, Any]:
        logger.debug("Downloading s3://%s/%s", bucket, object_key)
        response = self._client.get_object(bucket, object_key)
        try:
            raw = response.read()
            return json.loads(raw.decode("utf-8"))
        finally:
            response.close()
            response.release_conn()

    def upload_json(self, bucket: str, object_key: str, payload: dict[str, Any]) -> str:
        encoded = json.dumps(payload, default=str).encode("utf-8")
        stream = io.BytesIO(encoded)
        self._client.put_object(
            bucket_name=bucket,
            object_name=object_key,
            data=stream,
            length=len(encoded),
            content_type="application/json",
        )
        logger.info("Uploaded artifact s3://%s/%s (%d bytes)", bucket, object_key, len(encoded))
        return object_key
