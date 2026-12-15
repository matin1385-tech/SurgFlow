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
- `backend/` — Next.js 15 (App Router, TypeScript) API Gateway / BFF, Mongoose models, MinIO artifact client, RabbitMQ publisher + SSE stream, and synchronous drag-and-drop constraint validator.
- `frontend/` — React.js (Vite + TypeScript + Tailwind CSS) Interactive Gantt Dashboard with drag-and-drop manual overrides, disruption injection controls, Monte Carlo risk analytics, and live RabbitMQ job progress tracking.
- `infra/` — MongoDB index initialization scripts.
- `docker-compose.yml` — Full local orchestration (`mongodb`, `rabbitmq`, `minio`, `minio-setup`, `python-worker`, `nextjs-backend`, `react-frontend`).

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose up --build
```

Services once running:
- **React Gantt Dashboard:** `http://localhost:5173`
- **Next.js BFF API:** `http://localhost:3001`
- **RabbitMQ Management UI:** `http://localhost:15672`
- **MinIO Console:** `http://localhost:9001`

## Local Verification & Tests

```bash
# 1. Python Core & Worker Pipeline Tests
cd worker-core && .venv/bin/pytest -v

# 2. Next.js Backend Typecheck, Unit Tests & Build
cd backend && npm run typecheck && npm test && npm run build

# 3. React Frontend Typecheck & Production Build
cd frontend && npm run typecheck && npm run build
```

## Parallel Version Branches

Each milestone is preserved on an independent, open-ended parallel release branch cut from `main`:
- `release/v0.1.0-core-math` — Infra, Pydantic v2 models, synthetic generator, CP-SAT solver, dynamic rescheduler, Monte Carlo simulator & `pytest` suite.
- `release/v0.2.0-worker` — RabbitMQ consumer (manual ACK/NACK + DLQ), MinIO & MongoDB adapters, and end-to-end worker pipeline tests.
- `release/v0.3.0-backend` — Next.js App Router BFF endpoints, SSE job event stream, and synchronous constraint validator.
- `release/v0.4.0-frontend` — React Interactive Gantt Dashboard, drag-and-drop manual override, disruption panel, and Monte Carlo risk analytics.
