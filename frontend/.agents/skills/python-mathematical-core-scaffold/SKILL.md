---
name: python-mathematical-core-scaffold
description: Skill for bootstrapping and scaffolding a new Python computational microservice project adhering to the 3-tier architecture, Pydantic validation, FastAPI REST endpoints, local filesystem data transfer, Webhooks, and Container Healthchecks.
---

# Python Mathematical Core Scaffold Skill

Use this skill when initializing or bootstrapping a **new computational Python microservice** project.

## Workflow

### 1. Initialize Directory Tree
Create the standard directory layout in the project root:
```bash
mkdir -p api/routes common/tools data output dev-tools
```

### 2. Copy Core Resources
Copy template assets from `resources/` into the new project:
- Copy `resources/logger.py` -> `common/tools/logger.py`
- Copy `resources/schemas_template.py` -> `common/tools/schemas.py`
- Copy `resources/webhook_caller.py` -> `common/tools/webhook_caller.py`
- Copy `resources/healthcheck.py` -> `common/tools/healthcheck.py`
- Copy `resources/safe_divide.py` -> `common/tools/safe_divide.py`
- Copy `resources/docker-compose.template.yml` -> `docker-compose.yml`
- Copy `resources/Dockerfile.template` -> `Dockerfile`

### 3. Setup Requirements
Create `requirements.txt` containing foundational packages:
```text
numpy
pandas
scikit-learn
openpyxl
python-dotenv
requests
pydantic
fastapi
uvicorn[standard]
pyinstaller
```

### 4. Create `common/tools/__init__.py` & `api/__init__.py`
Ensure `__init__.py` files are present but **clean** (avoid eager heavy imports to prevent circular dependencies).

### 5. Setup Desktop & Nextron Readiness (PyInstaller)
- In `api/main.py`: Include `multiprocessing.freeze_support()`, bind CLI args (`--port`, `--host`, `--data-dir`, `--output-dir`), provide `POST /shutdown` route, and pass the `app` instance directly to `uvicorn.run(app, ...)`.
- Add `build_exe.py` and `core_service.spec` configured for `--onedir` bundling and hidden-imports for FastAPI/ML packages.

### 6. Verify Scaffold Integrity
Run syntax check across generated files:
```bash
python3 -m compileall common/ api/
```

### 7. Next Steps
Once the core scaffold is bootstrapped, proceed to add individual computational modules using the `single-module-development` skill.

