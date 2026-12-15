"""
Container Healthcheck Script for FeroAl Core Service.
Checks active connectivity to the Core API server.
Exits with code 0 if healthy, or code 1 if healthcheck fails.
Designed for use in Docker and docker-compose healthchecks.
"""

import sys
import os
import urllib.request
from pathlib import Path

# Ensure project root is in sys.path
CURRENT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = CURRENT_DIR.parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


def check_api_server() -> bool:
    """Verifies that the Core Service FastAPI server is responding."""
    port = os.environ.get("PORT", "8001")
    url = f"http://127.0.0.1:{port}/health"
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=3) as resp:
            return 200 <= resp.status < 300
    except Exception as e:
        sys.stderr.write(f"[Healthcheck Warning] Core API unreachable on {url}: {e}\n")
        return False


def main():
    api_ok = check_api_server()

    if api_ok:
        sys.stdout.write("[Healthcheck OK] Core API server is healthy.\n")
        sys.exit(0)
    else:
        sys.stderr.write("[Healthcheck FAILED] Core API server unreachable.\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
