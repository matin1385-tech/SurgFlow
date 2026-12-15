"""
Webhook Client Module.
Sends HTTP callbacks to Express backend on task success or failure.
"""

import json
import os
import requests
from common.tools.logger import get_logger

logger = get_logger("webhook_caller")

def webhook_caller(url: str, json_data: dict = None, headers: dict = None, timeout: int = 10) -> dict:
    if not url:
        logger.warning("No webhook URL provided. Skipping webhook call.")
        return {"success": False, "error": "No webhook URL specified"}

    req_headers = {"Content-Type": "application/json"}
    if headers:
        req_headers.update(headers)

    try:
        response = requests.post(url, json=json_data, headers=req_headers, timeout=timeout)
        if response.status_code in (200, 201, 202, 204):
            logger.info(f"Webhook delivered successfully to {url} (Status: {response.status_code})")
            return {"success": True, "status_code": response.status_code}
        else:
            logger.warning(f"Webhook call returned non-2xx status ({response.status_code}): {response.text}")
            return {"success": False, "status_code": response.status_code, "error": response.text}
    except Exception as e:
        logger.error(f"Failed to deliver webhook to {url}: {e}")
        return {"success": False, "error": str(e)}
