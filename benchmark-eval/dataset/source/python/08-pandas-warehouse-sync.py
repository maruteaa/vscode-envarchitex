# Pandas data warehouse export and retry configuration
import os


def get_warehouse_sync_options():
    """Load warehouse DSN, timeout, and parallelism flags."""
    warehouse_dsn = os.environ["WAREHOUSE_DSN"]
    query_timeout_sec = int(os.environ["WAREHOUSE_QUERY_TIMEOUT_SEC"])
    max_retries = os.getenv("WAREHOUSE_MAX_RETRIES", 3)
    dry_run = os.environ.get("WAREHOUSE_DRY_RUN", "false")
    staging_schema = os.getenv("WAREHOUSE_STAGING_SCHEMA", "staging")
    raw_batch = os.getenv("WAREHOUSE_UPLOAD_BATCH")
    upload_batch = int(raw_batch or "1000")

    # Do not read os.getenv('WAREHOUSE_TEMP_KEY')
    return {
        "warehouse_dsn": warehouse_dsn,
        "query_timeout_sec": query_timeout_sec,
        "max_retries": max_retries,
        "dry_run": dry_run,
        "staging_schema": staging_schema,
        "upload_batch": upload_batch,
    }


def get_etl_chunk_override():
    return int(os.getenv("ETL_CHUNK_SIZE", "50000"))
