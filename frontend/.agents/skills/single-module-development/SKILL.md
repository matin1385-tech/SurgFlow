---
name: single-module-development
description: Skill for developing, decomposing, or adding a single domain computational module (e.g. calc_price, arpa) adhering to the 3-tier architecture.
---

# Single Module Development Skill

Use this skill when building a **new domain computational module** or refactoring an existing module within a computational microservice (e.g. `calc_price`, `arpa`).

## Module Layout

Every single domain module MUST follow this layout:

```
<module_name>/
├── __init__.py
├── helpers/
│   ├── __init__.py
│   ├── config.py           # Configuration defaults & parameter merge
│   ├── preprocessing.py    # Data loading, cleaning, outlier removal
│   ├── modeling.py         # Pure ML, mathematical formulas, regression
│   └── reporting.py        # Report generation, excel export
├── main.py                 # Pure orchestrator pipeline (< 100 lines)
└── service.py              # Service execution & webhook notification layer
```

---

## Step-by-Step Implementation Workflow

### Step 1: Create Directory Structure
```bash
mkdir -p <module_name>/helpers
touch <module_name>/__init__.py <module_name>/helpers/__init__.py
```

### Step 2: Implement Pure Computational Helpers (`helpers/*.py`)
Develop isolated, pure functions in `helpers/`.
- **Pure Functions**: Accept parameters explicitly; return processed DataFrames, dictionaries, or models.
- **No Global Mutations**: Do NOT mutate input arguments or global state.
- **Safe Operations**: Use `safe_divide` for division operations.
- **Example (`helpers/preprocessing.py`)**:
```python
import pandas as pd

def clean_data(df: pd.DataFrame, date_col: str) -> pd.DataFrame:
    cleaned = df.copy()
    cleaned[date_col] = pd.to_datetime(cleaned[date_col])
    return cleaned.dropna()
```

### Step 3: Implement Pipeline Orchestrator (`main.py`)
- **Strict Size Constraint**: Must be **under 100 lines of code**.
- **Pure Chaining**: Only chain helper functions from `helpers/`.
- **No Direct Logic**: NO raw formulas, NO loops over DataFrames, NO `exit()` calls.
- **Custom Exception**: Define a custom domain exception (e.g., `<ModuleName>ProcessingError`).
- **Example (`main.py`)**:
```python
from pathlib import Path
from <module_name>.helpers.preprocessing import clean_data
from <module_name>.helpers.modeling import compute_results
from <module_name>.helpers.reporting import export_excel

class ModuleProcessingError(Exception):
    """Raised when calculation pipeline encounters an unrecoverable domain error."""
    pass

def run_<module_name>(data_path: str, output_path: str, **kwargs) -> dict:
    if not Path(data_path).is_file():
        raise ModuleProcessingError(f"Input file not found: {data_path}")

    # 1. Clean
    cleaned_df = clean_data(data_path)
    if cleaned_df.empty:
        raise ModuleProcessingError("Cleaned dataset is empty.")

    # 2. Compute
    model_output = compute_results(cleaned_df, **kwargs)

    # 3. Export
    results_file = export_excel(model_output, output_path)

    return {"results_path": results_file, "status": "success"}
```

### Step 4: Define Task Payload Schema (`common/tools/schemas.py`)
Add a Pydantic payload model for the module to enforce input contract and handle casing aliases (e.g. `DATA_PATH` vs `data_path`):
```python
class <ModuleName>TaskPayload(BaseModel):
    task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    data_path: str
    output_dir: Optional[str] = None
    webhook_url: Optional[str] = None
    raw_payload: Dict[str, Any] = Field(default_factory=dict)
```

### Step 5: Implement Module Service (`service.py`)
The service layer handles validation, resolving local filesystem paths, invoking the pipeline, and webhook dispatch:
1. Parse & validate body using `<ModuleName>TaskPayload`.
2. On validation error: Dispatch failure webhook immediately to `webhook_url` and return error dict.
3. Resolve input file paths directly from shared local filesystem (`data/`).
4. Execute `run_<module_name>` pipeline.
5. Save result file to shared local filesystem (`output/`).
6. Dispatch success webhook to Express with `task_id`, `status: success`, and `file_path`.
7. On execution error: Dispatch failure webhook to Express with error message.

### Step 6: Expose REST API Endpoint (`api/routes/<module_name>.py`)
In `api/routes/<module_name>.py`, register the HTTP endpoint:
```python
@router.post("/<module_name>", status_code=status.HTTP_202_ACCEPTED)
@router.post("/api/v1/<module_name>", status_code=status.HTTP_202_ACCEPTED)
async def trigger_<module_name>(raw_payload: Dict[str, Any], background_tasks: BackgroundTasks):
    payload = <ModuleName>TaskPayload(**raw_payload)
    background_tasks.add_task(execute_<module_name>_task, payload)
    return {
        "status": "accepted",
        "task_id": payload.task_id,
        "message": "<module_name> task accepted and running in background.",
    }
```
Include router in `api/main.py`:
```python
app.include_router(<module_name>_router)
```

### Step 7: Create Verification Tests in `dev-tools/`
Add `<module>_direct_test.py` (for testing `main.py` directly) and `<module>_api_test.py` (for testing end-to-end via REST API & Webhook callback).

### Step 8: Update PyInstaller Spec (`core_service.spec`) & Postman Collection
1. Ensure the module's `service.py` supports `DATA_DIR` and `OUTPUT_DIR` environment variables for desktop integration.
2. Add the new module and helpers to `hiddenimports` in `core_service.spec` and `build_exe.py`.
3. Add the new module's endpoints (both Async and Sync modes) to `FeroAl_Core_Service.postman_collection.json`.
