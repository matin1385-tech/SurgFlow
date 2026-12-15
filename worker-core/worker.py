"""Production RabbitMQ consumer worker for SurgFlow optimization & simulation queues."""

from __future__ import annotations

import json
import logging
import signal
import sys
import time
from typing import Any

import pika
from pika.adapters.blocking_connection import BlockingChannel
from pika.spec import Basic, BasicProperties
from pydantic import ValidationError

from job_processor import JobProcessor
from job_schemas import JobCompletionEvent, JobMessage
from storage.minio_client import MinIOStorageClient
from storage.mongo_repo import MongoJobRepository
from worker_config import WorkerSettings

logger = logging.getLogger("surgflow.worker")


class SurgFlowWorker:
    """Resilient RabbitMQ worker with manual ACK/NACK, DLQ routing, and event publishing."""

    def __init__(
        self,
        settings: WorkerSettings,
        processor: JobProcessor,
    ) -> None:
        self._settings = settings
        self._processor = processor
        self._connection: pika.BlockingConnection | None = None
        self._channel: BlockingChannel | None = None
        self._should_stop = False

    def _connect_with_retry(self, max_attempts: int = 12) -> pika.BlockingConnection:
        params = pika.URLParameters(self._settings.rabbitmq_url)
        params.heartbeat = 60
        params.blocked_connection_timeout = 300

        delay = 2.0
        for attempt in range(1, max_attempts + 1):
            try:
                logger.info("Connecting to RabbitMQ (attempt %d/%d)...", attempt, max_attempts)
                return pika.BlockingConnection(params)
            except pika.exceptions.AMQPError as exc:
                if attempt == max_attempts:
                    raise
                logger.warning("RabbitMQ unavailable (%s). Retrying in %.1fs...", exc, delay)
                time.sleep(delay)
                delay = min(delay * 1.5, 20.0)
        raise RuntimeError("Failed to establish RabbitMQ connection.")

    def _declare_topology(self, channel: BlockingChannel) -> None:
        # Dead-letter exchange & queue for poison/malformed messages
        channel.exchange_declare(
            exchange=self._settings.rabbitmq_dlx_exchange,
            exchange_type="fanout",
            durable=True,
        )
        channel.queue_declare(queue=self._settings.rabbitmq_dlq_name, durable=True)
        channel.queue_bind(
            queue=self._settings.rabbitmq_dlq_name,
            exchange=self._settings.rabbitmq_dlx_exchange,
        )

        # Fanout exchange for broadcasting job completion/failure events to Next.js BFF
        channel.exchange_declare(
            exchange=self._settings.rabbitmq_events_exchange,
            exchange_type="fanout",
            durable=True,
        )

        # Durable task queues wired to DLX
        queue_args = {"x-dead-letter-exchange": self._settings.rabbitmq_dlx_exchange}
        for q_name in (
            self._settings.rabbitmq_optimization_queue,
            self._settings.rabbitmq_reschedule_queue,
            self._settings.rabbitmq_simulation_queue,
        ):
            channel.queue_declare(queue=q_name, durable=True, arguments=queue_args)

        channel.basic_qos(prefetch_count=self._settings.worker_prefetch_count)

    def handle_delivery(
        self,
        channel: BlockingChannel,
        method: Basic.Deliver,
        properties: BasicProperties,
        body: bytes,
    ) -> None:
        """Process a single RabbitMQ delivery with strict manual ACK/NACK semantics."""
        try:
            payload = json.loads(body.decode("utf-8"))
            job_msg = JobMessage.model_validate(payload)
        except (UnicodeDecodeError, json.JSONDecodeError, ValidationError) as exc:
            logger.error(
                "Malformed message on queue=%s tag=%s — routing to DLQ: %s",
                method.routing_key,
                method.delivery_tag,
                exc,
            )
            channel.basic_nack(delivery_tag=method.delivery_tag, requeue=False)
            return

        event: JobCompletionEvent = self._processor.process(job_msg)

        # Broadcast completion/failure event to `job_events` exchange
        channel.basic_publish(
            exchange=self._settings.rabbitmq_events_exchange,
            routing_key=f"job.{event.status.value.lower()}",
            body=event.model_dump_json().encode("utf-8"),
            properties=pika.BasicProperties(
                content_type="application/json",
                delivery_mode=2,  # persistent
                correlation_id=event.job_id,
            ),
        )
        channel.basic_ack(delivery_tag=method.delivery_tag)
        logger.info(
            "ACKed job_id=%s status=%s (published to exchange=%s)",
            event.job_id,
            event.status.value,
            self._settings.rabbitmq_events_exchange,
        )

    def start(self) -> None:
        self._connection = self._connect_with_retry()
        self._channel = self._connection.channel()
        self._declare_topology(self._channel)

        for q_name in (
            self._settings.rabbitmq_optimization_queue,
            self._settings.rabbitmq_reschedule_queue,
            self._settings.rabbitmq_simulation_queue,
        ):
            self._channel.basic_consume(
                queue=q_name,
                on_message_callback=self.handle_delivery,
                auto_ack=False,
            )

        logger.info(
            "SurgFlow worker ready — consuming [%s, %s, %s] (prefetch=%d)",
            self._settings.rabbitmq_optimization_queue,
            self._settings.rabbitmq_reschedule_queue,
            self._settings.rabbitmq_simulation_queue,
            self._settings.worker_prefetch_count,
        )
        try:
            self._channel.start_consuming()
        except KeyboardInterrupt:
            self.stop()

    def stop(self) -> None:
        if self._should_stop:
            return
        self._should_stop = True
        logger.info("Shutting down SurgFlow worker gracefully...")
        if self._channel and self._channel.is_open:
            try:
                self._channel.stop_consuming()
            except Exception:
                pass
        if self._connection and self._connection.is_open:
            try:
                self._connection.close()
            except Exception:
                pass


def main() -> None:
    settings = WorkerSettings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        stream=sys.stdout,
    )

    storage = MinIOStorageClient(settings)
    storage.ensure_buckets()

    repo = MongoJobRepository(settings)
    repo.ping()
    logger.info("Connected to MongoDB database '%s' and MinIO '%s'.", settings.mongo_db, settings.minio_endpoint)

    processor = JobProcessor(settings=settings, storage=storage, repository=repo)
    worker = SurgFlowWorker(settings=settings, processor=processor)

    def _handle_signal(signum: int, _: Any) -> None:
        logger.info("Received signal %d", signum)
        worker.stop()
        repo.close()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    try:
        worker.start()
    finally:
        repo.close()


if __name__ == "__main__":
    main()
