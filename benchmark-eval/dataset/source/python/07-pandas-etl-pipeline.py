"""Pandas batch ETL pipeline runtime parameters."""
import os


def build_etl_params():
    input_bucket = os.environ["ETL_INPUT_BUCKET"]
    output_prefix = os.getenv("ETL_OUTPUT_PREFIX", "curated/daily")
    chunk_size = int(os.getenv("ETL_CHUNK_SIZE", "50000"))
    null_ratio_limit = float(os.environ.get("ETL_MAX_NULL_RATIO", "0.05"))
    strict_schema = os.getenv("ETL_STRICT_SCHEMA", "True") == "True"
    compression = os.environ.get("ETL_PARQUET_COMPRESSION", "snappy")

    # Ignored comment: os.environ['ETL_LEGACY_PATH']
    hint = "Use os.environ.get('ETL_SAMPLE_BUCKET') in test notebooks"

    return {
        "input_bucket": input_bucket,
        "output_prefix": output_prefix,
        "chunk_size": chunk_size,
        "null_ratio_limit": null_ratio_limit,
        "strict_schema": strict_schema,
        "compression": compression,
        "hint": hint,
    }
