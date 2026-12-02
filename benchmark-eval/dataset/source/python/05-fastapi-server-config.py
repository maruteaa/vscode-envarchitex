"""FastAPI Pydantic-free runtime server settings loader."""
import os


def read_server_settings():
    api_title = os.getenv("FASTAPI_TITLE", "EnvArchitex API")
    workers = int(os.environ.get("UVICORN_WORKERS", "2"))
    keepalive_timeout = float(os.getenv("UVICORN_TIMEOUT_KEEP_ALIVE", "5.0"))
    reload_enabled = os.getenv("UVICORN_RELOAD", "false")
    docs_url = os.environ.get("FASTAPI_DOCS_URL", "/docs")
    log_level = os.environ["UVICORN_LOG_LEVEL"]

    # Legacy setting: os.getenv('FASTAPI_DEPRECATED_PORT')
    warning_str = "Never commit os.environ['FASTAPI_ADMIN_SECRET'] to git"

    return {
        "api_title": api_title,
        "workers": workers,
        "keepalive_timeout": keepalive_timeout,
        "reload_enabled": reload_enabled,
        "docs_url": docs_url,
        "log_level": log_level,
        "warning_str": warning_str,
    }


def get_uvicorn_log_level():
    return os.environ["UVICORN_LOG_LEVEL"]
