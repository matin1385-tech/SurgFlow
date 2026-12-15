"""
Data Contract Schemas for FeroAl Microservices.
Defines Pydantic models for CalcPrice and ARPA task payloads to enforce
strong typing, filesystem path validation, and flexible alias mapping (e.g. DATA_PATH vs data_path).
"""

import os
import uuid
from typing import Any, Dict, List, Optional, Union

try:
    from pydantic import BaseModel, Field, model_validator
    PYDANTIC_V2 = True
except ImportError:
    try:
        from pydantic import BaseModel, Field, root_validator
        PYDANTIC_V2 = False
    except ImportError:
        PYDANTIC_V2 = None


def _extract_field(data: Dict[str, Any], *candidates: str, default: Any = None) -> Any:
    for key in candidates:
        if key in data and data[key] not in (None, ""):
            return data[key]
    lower_map = {k.lower(): v for k, v in data.items() if v not in (None, "")}
    for key in candidates:
        if key.lower() in lower_map:
            return lower_map[key.lower()]
    return default


if PYDANTIC_V2 is True:

    class CalcPriceTaskPayload(BaseModel):
        task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
        webhook_url: Optional[str] = Field(
            default_factory=lambda: os.environ.get("WEBHOOK_URL")
        )
        data_path: str
        conditions_path: Optional[str] = None
        output_dir: Optional[str] = None
        start_date: Optional[str] = None
        end_date: Optional[str] = None
        grades: Optional[Union[str, List[str]]] = None
        min_samples_leaf_user: Optional[int] = None
        bucket_name: Optional[str] = None
        raw_payload: Dict[str, Any] = Field(default_factory=dict)

        @model_validator(mode="before")
        @classmethod
        def pre_process_payload(cls, data: Any) -> Any:
            if not isinstance(data, dict):
                return data

            task_id = _extract_field(data, "task_id", "TASK_ID", "id", "ID", default=str(uuid.uuid4()))
            webhook_url = _extract_field(
                data, "WEBHOOK_URL", "webhook_url",
                default=os.environ.get("WEBHOOK_URL")
            )
            data_path = _extract_field(
                data, "DATA_PATH", "data_path", "DATA_FILE", "data_file"
            )
            if not data_path:
                raise ValueError("Missing required field 'data_path' (aliases: DATA_PATH, data_path)")

            conditions_path = _extract_field(
                data, "CONDITIONS_PATH", "conditions_path", "CONDITIONS_FILE", "conditions_file"
            )
            output_dir = _extract_field(
                data, "OUTPUT_DIR", "output_dir", "OUTPUT_PATH", "output_path"
            )
            start_date = _extract_field(data, "START_DATE", "start_date")
            end_date = _extract_field(data, "END_DATE", "end_date")
            grades = _extract_field(data, "GRADES", "grades")

            min_samples = _extract_field(data, "MIN_SAMPLES_LEAF_USER", "min_samples_leaf_user")
            if min_samples is not None:
                try:
                    min_samples = int(min_samples)
                except (ValueError, TypeError):
                    min_samples = None

            bucket_name = _extract_field(data, "BUCKET_NAME", "bucket_name")

            return {
                "task_id": str(task_id),
                "webhook_url": webhook_url,
                "data_path": str(data_path),
                "conditions_path": str(conditions_path) if conditions_path else None,
                "output_dir": str(output_dir) if output_dir else None,
                "start_date": str(start_date) if start_date else None,
                "end_date": str(end_date) if end_date else None,
                "grades": grades,
                "min_samples_leaf_user": min_samples,
                "bucket_name": str(bucket_name) if bucket_name else None,
                "raw_payload": data,
            }

    class ArpaTaskPayload(BaseModel):
        task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
        grade_file: str
        header_file: str
        input_file: str
        mean_movement_coefficient: float
        heat_in_year: float
        output_path: Optional[str] = None
        output_filename: Optional[str] = None
        webhook_url: Optional[str] = Field(
            default_factory=lambda: os.environ.get("WEBHOOK_URL")
        )
        bucket_name: Optional[str] = None
        retention_seconds: Optional[float] = None
        raw_payload: Dict[str, Any] = Field(default_factory=dict)

        @model_validator(mode="before")
        @classmethod
        def pre_process_payload(cls, data: Any) -> Any:
            if not isinstance(data, dict):
                return data

            task_id = _extract_field(data, "task_id", "TASK_ID", "id", "ID", default=str(uuid.uuid4()))
            grade_file = _extract_field(data, "GRADE_FILE", "grade_file")
            if not grade_file:
                raise ValueError("Missing required ARPA parameter: 'grade_file' (GRADE_FILE)")

            header_file = _extract_field(data, "HEADER_FILE", "header_file")
            if not header_file:
                raise ValueError("Missing required ARPA parameter: 'header_file' (HEADER_FILE)")

            input_file = _extract_field(data, "INPUT_FILE", "input_file")
            if not input_file:
                raise ValueError("Missing required ARPA parameter: 'input_file' (INPUT_FILE)")

            mean_coef = _extract_field(data, "MEAN_MOVEMENT_COEFFICIENT", "mean_movement_coefficient")
            if mean_coef is None:
                raise ValueError("Missing required ARPA parameter: 'mean_movement_coefficient' (MEAN_MOVEMENT_COEFFICIENT)")
            try:
                mean_coef = float(mean_coef)
            except (ValueError, TypeError):
                raise ValueError(f"Invalid 'mean_movement_coefficient': {mean_coef}. Must be a float.")

            heat_year = _extract_field(data, "HEAT_IN_YEAR", "heat_in_year")
            if heat_year is None:
                raise ValueError("Missing required ARPA parameter: 'heat_in_year' (HEAT_IN_YEAR)")
            try:
                heat_year = float(heat_year)
            except (ValueError, TypeError):
                raise ValueError(f"Invalid 'heat_in_year': {heat_year}. Must be a float.")

            output_path = _extract_field(data, "OUTPUT_PATH", "output_path")
            output_filename = _extract_field(data, "OUTPUT_FILENAME", "output_filename")
            webhook_url = _extract_field(data, "WEBHOOK_URL", "webhook_url", default=os.environ.get("WEBHOOK_URL"))
            bucket_name = _extract_field(data, "BUCKET_NAME", "bucket_name")

            return {
                "task_id": str(task_id),
                "grade_file": str(grade_file),
                "header_file": str(header_file),
                "input_file": str(input_file),
                "mean_movement_coefficient": mean_coef,
                "heat_in_year": heat_year,
                "output_path": str(output_path) if output_path else None,
                "output_filename": str(output_filename) if output_filename else None,
                "webhook_url": webhook_url,
                "bucket_name": str(bucket_name) if bucket_name else None,
                "retention_seconds": None,
                "raw_payload": data,
            }

elif PYDANTIC_V2 is False:

    class CalcPriceTaskPayload(BaseModel):  # type: ignore
        task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
        webhook_url: Optional[str] = Field(
            default_factory=lambda: os.environ.get("WEBHOOK_URL")
        )
        data_path: str
        conditions_path: Optional[str] = None
        output_dir: Optional[str] = None
        start_date: Optional[str] = None
        end_date: Optional[str] = None
        grades: Optional[Union[str, List[str]]] = None
        min_samples_leaf_user: Optional[int] = None
        bucket_name: Optional[str] = None
        raw_payload: Dict[str, Any] = Field(default_factory=dict)

        @root_validator(pre=True)  # type: ignore
        def pre_process_payload(cls, data: Any) -> Any:
            if not isinstance(data, dict):
                return data

            task_id = _extract_field(data, "task_id", "TASK_ID", "id", "ID", default=str(uuid.uuid4()))
            webhook_url = _extract_field(
                data, "WEBHOOK_URL", "webhook_url",
                default=os.environ.get("WEBHOOK_URL")
            )
            data_path = _extract_field(
                data, "DATA_PATH", "data_path", "DATA_FILE", "data_file"
            )
            if not data_path:
                raise ValueError("Missing required field 'data_path' (aliases: DATA_PATH, data_path)")

            conditions_path = _extract_field(
                data, "CONDITIONS_PATH", "conditions_path", "CONDITIONS_FILE", "conditions_file"
            )
            output_dir = _extract_field(
                data, "OUTPUT_DIR", "output_dir", "OUTPUT_PATH", "output_path"
            )
            start_date = _extract_field(data, "START_DATE", "start_date")
            end_date = _extract_field(data, "END_DATE", "end_date")
            grades = _extract_field(data, "GRADES", "grades")

            min_samples = _extract_field(data, "MIN_SAMPLES_LEAF_USER", "min_samples_leaf_user")
            if min_samples is not None:
                try:
                    min_samples = int(min_samples)
                except (ValueError, TypeError):
                    min_samples = None

            bucket_name = _extract_field(data, "BUCKET_NAME", "bucket_name")

            return {
                "task_id": str(task_id),
                "webhook_url": webhook_url,
                "data_path": str(data_path),
                "conditions_path": str(conditions_path) if conditions_path else None,
                "output_dir": str(output_dir) if output_dir else None,
                "start_date": str(start_date) if start_date else None,
                "end_date": str(end_date) if end_date else None,
                "grades": grades,
                "min_samples_leaf_user": min_samples,
                "bucket_name": str(bucket_name) if bucket_name else None,
                "raw_payload": data,
            }

    class ArpaTaskPayload(BaseModel):  # type: ignore
        task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
        grade_file: str
        header_file: str
        input_file: str
        mean_movement_coefficient: float
        heat_in_year: float
        output_path: Optional[str] = None
        output_filename: Optional[str] = None
        webhook_url: Optional[str] = Field(
            default_factory=lambda: os.environ.get("WEBHOOK_URL")
        )
        bucket_name: Optional[str] = None
        retention_seconds: Optional[float] = None
        raw_payload: Dict[str, Any] = Field(default_factory=dict)

        @root_validator(pre=True)  # type: ignore
        def pre_process_payload(cls, data: Any) -> Any:
            if not isinstance(data, dict):
                return data

            task_id = _extract_field(data, "task_id", "TASK_ID", "id", "ID", default=str(uuid.uuid4()))
            grade_file = _extract_field(data, "GRADE_FILE", "grade_file")
            if not grade_file:
                raise ValueError("Missing required ARPA parameter: 'grade_file'")

            header_file = _extract_field(data, "HEADER_FILE", "header_file")
            if not header_file:
                raise ValueError("Missing required ARPA parameter: 'header_file'")

            input_file = _extract_field(data, "INPUT_FILE", "input_file")
            if not input_file:
                raise ValueError("Missing required ARPA parameter: 'input_file'")

            mean_coef = _extract_field(data, "MEAN_MOVEMENT_COEFFICIENT", "mean_movement_coefficient")
            if mean_coef is None:
                raise ValueError("Missing required ARPA parameter: 'mean_movement_coefficient'")
            mean_coef = float(mean_coef)

            heat_year = _extract_field(data, "HEAT_IN_YEAR", "heat_in_year")
            if heat_year is None:
                raise ValueError("Missing required ARPA parameter: 'heat_in_year'")
            heat_year = float(heat_year)

            output_path = _extract_field(data, "OUTPUT_PATH", "output_path")
            output_filename = _extract_field(data, "OUTPUT_FILENAME", "output_filename")
            webhook_url = _extract_field(data, "WEBHOOK_URL", "webhook_url", default=os.environ.get("WEBHOOK_URL"))
            bucket_name = _extract_field(data, "BUCKET_NAME", "bucket_name")

            return {
                "task_id": str(task_id),
                "grade_file": str(grade_file),
                "header_file": str(header_file),
                "input_file": str(input_file),
                "mean_movement_coefficient": mean_coef,
                "heat_in_year": heat_year,
                "output_path": str(output_path) if output_path else None,
                "output_filename": str(output_filename) if output_filename else None,
                "webhook_url": webhook_url,
                "bucket_name": str(bucket_name) if bucket_name else None,
                "retention_seconds": None,
                "raw_payload": data,
            }

else:
    class _PayloadBase:
        def __init__(self, **kwargs):
            for k, v in kwargs.items():
                setattr(self, k, v)

        def dict(self):
            return self.__dict__

        def model_dump(self):
            return self.__dict__

    class CalcPriceTaskPayload(_PayloadBase):
        def __init__(self, **data):
            task_id = _extract_field(data, "task_id", "TASK_ID", "id", "ID", default=str(uuid.uuid4()))
            webhook_url = _extract_field(data, "WEBHOOK_URL", "webhook_url", default=os.environ.get("WEBHOOK_URL"))
            data_path = _extract_field(data, "DATA_PATH", "data_path")
            if not data_path:
                raise ValueError("Missing required field 'data_path'")

            conditions_path = _extract_field(data, "CONDITIONS_PATH", "conditions_path")
            output_dir = _extract_field(data, "OUTPUT_DIR", "output_dir", "OUTPUT_PATH", "output_path")
            start_date = _extract_field(data, "START_DATE", "start_date")
            end_date = _extract_field(data, "END_DATE", "end_date")
            grades = _extract_field(data, "GRADES", "grades")
            min_samples = _extract_field(data, "MIN_SAMPLES_LEAF_USER", "min_samples_leaf_user")

            super().__init__(
                task_id=str(task_id),
                webhook_url=webhook_url,
                data_path=str(data_path),
                conditions_path=str(conditions_path) if conditions_path else None,
                output_dir=str(output_dir) if output_dir else None,
                start_date=str(start_date) if start_date else None,
                end_date=str(end_date) if end_date else None,
                grades=grades,
                min_samples_leaf_user=min_samples,
                raw_payload=data,
            )

    class ArpaTaskPayload(_PayloadBase):
        def __init__(self, **data):
            task_id = _extract_field(data, "task_id", "TASK_ID", "id", "ID", default=str(uuid.uuid4()))
            grade_file = _extract_field(data, "GRADE_FILE", "grade_file")
            header_file = _extract_field(data, "HEADER_FILE", "header_file")
            input_file = _extract_field(data, "INPUT_FILE", "input_file")
            mean_coef = float(_extract_field(data, "MEAN_MOVEMENT_COEFFICIENT", "mean_movement_coefficient", default=0.0))
            heat_year = float(_extract_field(data, "HEAT_IN_YEAR", "heat_in_year", default=0.0))
            output_path = _extract_field(data, "OUTPUT_PATH", "output_path")
            output_filename = _extract_field(data, "OUTPUT_FILENAME", "output_filename")
            webhook_url = _extract_field(data, "WEBHOOK_URL", "webhook_url", default=os.environ.get("WEBHOOK_URL"))

            super().__init__(
                task_id=str(task_id),
                grade_file=str(grade_file),
                header_file=str(header_file),
                input_file=str(input_file),
                mean_movement_coefficient=mean_coef,
                heat_in_year=heat_year,
                output_path=str(output_path) if output_path else None,
                output_filename=str(output_filename) if output_filename else None,
                webhook_url=webhook_url,
                raw_payload=data,
            )
