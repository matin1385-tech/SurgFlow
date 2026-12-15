# Core Architecture & Engineering Standards

> **Scope**: Universal rules for AI agents and human developers building or modifying computational microservices in Python.
> **Compliance**: Mandatory across all current and future projects.

---

## 1. Architectural Philosophy (3-Tier Separation of Concerns)

Every computational microservice MUST enforce a strict 3-tier boundary:

```
+-----------------------------------------------------------------------+
| Layer 1: Transport & Service Layer (api/ & <module>/service.py)       |
| - Receives HTTP REST API requests via FastAPI (e.g. POST /calc_price)  |
| - Validates input JSON payloads via Pydantic schemas (schemas.py)     |
| - Returns immediate 202 Accepted response with task_id                |
| - Dispatches background execution (BackgroundTasks)                   |
| - Resolves inputs directly from shared local filesystem (data/)       |
| - Saves outputs directly to shared local filesystem (output/)         |
| - Dispatches HTTP Webhook notifications (Success / Failure) to Express|
+-----------------------------------------------------------------------+
                                  |
                                  v
+-----------------------------------------------------------------------+
| Layer 2: Pipeline Orchestrator (main.py)                             |
| - Pure orchestrator / pipeline (< 100 lines of code)                  |
| - ZERO direct mathematical, ML, or domain formulas in this file       |
| - Absolutely no knowledge of HTTP, API frameworks, or Webhooks        |
| - Purely chains helper functions from helpers/                        |
| - Raises custom module exceptions on domain errors                    |
+-----------------------------------------------------------------------+
                                  |
                                  v
+-----------------------------------------------------------------------+
| Layer 3: Pure Computational Units (helpers/*.py)                      |
| - Modular, testable, pure functions                                   |
| - Accepts parameters explicitly; returns clear data objects/dataframes |
| - ZERO global state mutations                                         |
| - Safe mathematical operations (guarded division, NaN handling)       |
+-----------------------------------------------------------------------+
```

---

## 2. Non-Negotiable Rules & Constraints

### Rule 1: NO `exit()` or `sys.exit()`
- **Forbidden**: Invoking `exit()`, `sys.exit()`, or `os._exit()` inside helper functions, service layers, or main orchestrators.
- **Rationale**: Calling `exit()` crashes the entire web server and kills running background jobs.
- **Required**: Define a custom domain exception (e.g., `ProcessingError`, `ArpaProcessingError`) and raise it.

### Rule 2: NO Direct Formulas or Heavy Logic in `main.py`
- **Forbidden**: Writing raw pandas data filtering, loops, scikit-learn models, or mathematical calculations directly inside `main.py`.
- **Required**: Keep `main.py` under 100 lines. It must strictly delegate every step to dedicated functions in `helpers/`.

### Rule 3: NO Global State Mutations & In-Place Argument Modification
- **Forbidden**: Using `global` variables, modifying module-level dictionaries (e.g. `CONFIG`), or mutating input DataFrames in-place (`df.drop(..., inplace=True)`).
- **Required**: Treat inputs as immutable. Create copies (`df = df.copy()`) and return modified instances explicitly.

### Rule 4: Mandatory Safe Mathematical Operations
- **Forbidden**: Unchecked division (`a / b`) or operations that produce unhandled `ZeroDivisionError`, `inf`, or `NaN`.
- **Required**: Use `safe_divide(numerator, denominator, default=0.0)` or explicit boundary checks before mathematical transformations.

### Rule 5: Always Report Status via Webhook
- **Forbidden**: Swallowing exceptions or ending task processing silently without notifying the Express backend.
- **Required**: Every task completion (success OR error) MUST invoke `webhook_caller` with `task_id`, `status` ("success" / "failed"), and output file path or error details.

### Rule 6: Input Payload Validation via Pydantic (`schemas.py`)
- **Forbidden**: Accessing raw untyped payload keys directly with default `dict.get()` without validation.
- **Required**: Parse and validate all incoming requests through Pydantic models (`CalcPriceTaskPayload`, `ArpaTaskPayload`). Handle casing aliases (e.g. `DATA_PATH`, `data_path`).

### Rule 7: Immediate 202 Accepted for Heavy Tasks
- **Forbidden**: Running long ML calculations synchronously within the HTTP request cycle, which causes client HTTP timeouts.
- **Required**: Validate request parameters, return `202 Accepted` with `task_id`, and execute the computation in `BackgroundTasks`.

### Rule 8: Desktop & PyInstaller Readiness (Nextron Integration)
- **Forbidden**: Hardcoding storage paths to relative `./data` or `./output`, which fail with `PermissionError` when installed in `C:\Program Files` on Windows.
- **Required**:
  1. Support `DATA_DIR` and `OUTPUT_DIR` environment variables or CLI flags (`--data-dir`, `--output-dir`) for `userData` path mapping.
  2. Always call `multiprocessing.freeze_support()` at the entry point.
  3. Pass `app` instance directly to `uvicorn.run(app, ...)` instead of an import string.
  4. Provide a graceful shutdown route (`POST /shutdown`).
  5. Keep `build_exe.py` and `core_service.spec` updated when new libraries or routes are added.

---

## 3. Directory Structure Standard

```
project-root/
├── api/                        # FastAPI REST web server
│   ├── routes/
│   │   ├── calc_price.py       # POST /calc_price endpoint
│   │   ├── arpa.py             # POST /arpa endpoint
│   │   └── health.py           # GET /health check
│   └── main.py                 # FastAPI application instance & CORS
├── common/
│   └── tools/
│       ├── logger.py           # Structured colored logger with ms timestamps
│       ├── schemas.py          # Pydantic task payload validation models
│       ├── webhook_caller.py   # Webhook client with retry and error reporting
│       └── healthcheck.py      # Container readiness/liveness healthcheck
├── <module_name>/              # Domain computational module (e.g. calc_price, arpa)
│   ├── helpers/                # Pure mathematical/processing functions
│   ├── main.py                 # Pipeline orchestrator (< 100 lines)
│   └── service.py              # Service execution & webhook notification layer
├── data/                       # Shared input files directory (mounted with backend)
├── output/                     # Shared output files directory (mounted with backend)
├── dev-tools/                  # Local testing & fake backend mocks
├── build_exe.py                # PyInstaller build automation script for Nextron
├── core_service.spec           # PyInstaller spec configuration
├── FeroAl_Core_Service.postman_collection.json # API Postman collection
├── .agents/                    # AI Agent rules and reusable skills
│   ├── rules/
│   │   └── core-standards.md
│   └── skills/
├── docker-compose.yml
├── Dockerfile
└── requirements.txt
```

---

## 4. Coding Style & Quality Guidelines

1. **Logging**: Use `get_logger(__name__)` from `common.tools.logger`. Do NOT use standard `print()`.
2. **Type Hints**: Annotate function parameters and return values in helper modules and services.
3. **Compilation**: All Python files MUST pass `python3 -m py_compile` without syntax or import errors.
4. **Clean Code**: Keep functions under 50 lines where possible, each with a single responsibility.
5. **Testing**: Maintain Postman collections and `dev-tools/` API test scripts for seamless developer handoff.
