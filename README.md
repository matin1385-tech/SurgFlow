# SurgFlow — Dynamic Operating Room (OR) Scheduling & Hospital Resource Optimization Engine

An enterprise-grade, event-driven B2B optimization and simulation platform for hospital Operating Room (OR) scheduling, dynamic disruption rescheduling, and stochastic risk analysis.

## Architecture

```
React UI (frontend/)  <--->  Next.js BFF API (backend/)  --->  RabbitMQ  --->  Python OR-Tools Worker (worker-core/)
                                    |                                                    |
                                    +----------> MongoDB (Metadata & Job State) <--------+
                                    +----------> MinIO   (Schedules & Reports)  <--------+
```

## Monorepo Layout

- `worker-core/` — Python 3.12+ CP-SAT optimization engine (`ortools`), dynamic rescheduler, log-normal Monte Carlo simulator (`numpy`/`scipy`), and RabbitMQ worker.
- `backend/` — Next.js (App Router, TypeScript) API Gateway / BFF, MongoDB models, MinIO artifact client, and RabbitMQ publisher.
- `frontend/` — React.js (TypeScript + Tailwind CSS) Interactive Gantt Dashboard with drag-and-drop overrides, disruption injection, and KPI cards.
- `infra/` — Database initialization scripts and infrastructure configs.
- `docker-compose.yml` — Full local orchestration (`mongodb`, `rabbitmq`, `minio`, `minio-setup`, `python-worker`, `nextjs-backend`, `react-frontend`).

## Development Milestones

- **Step 1 (`v0.1.0`)**: Monorepo infrastructure, Docker Compose, Pydantic v2 domain models, synthetic hospital generator, CP-SAT solver, dynamic rescheduler, Monte Carlo simulator, and `pytest` verification suite.
- **Step 2 (`v0.2.0`)**: RabbitMQ + MinIO + MongoDB Python worker integration.
- **Step 3 (`v0.3.0`)**: Next.js App Router BFF API & synchronous constraint validator.
- **Step 4 (`v0.4.0`)**: React Interactive Gantt Dashboard & live job tracking.
