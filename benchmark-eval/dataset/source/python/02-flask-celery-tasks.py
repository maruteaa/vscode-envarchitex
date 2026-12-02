# Flask Celery background worker configuration
import os


def build_celery_config():
    """Return Celery broker and retry settings."""
    broker_url = os.environ["CELERY_BROKER_URL"]
    result_backend = os.getenv("CELERY_RESULT_BACKEND", "redis://localhost:6379/1")
    task_soft_time_limit = int(os.environ["CELERY_SOFT_TIME_LIMIT"])
    worker_prefetch = os.environ.get("CELERY_PREFETCH_MULTIPLIER", 4)
    acks_late = bool(os.getenv("CELERY_TASK_ACKS_LATE"))
    ignore_result = os.getenv("CELERY_IGNORE_RESULT", "False") == "true"

    # Do not enable os.getenv('CELERY_LEGACY_PICKLE')
    banner = 'Use os.getenv("CELERY_BROKER_URL") to configure workers'

    return {
        "broker_url": broker_url,
        "result_backend": result_backend,
        "task_soft_time_limit": task_soft_time_limit,
        "worker_prefetch_multiplier": worker_prefetch,
        "task_acks_late": acks_late,
        "ignore_result": ignore_result,
        "banner": banner,
    }


def is_celery_debug():
    return os.getenv("FLASK_DEBUG", "false") == "true"
