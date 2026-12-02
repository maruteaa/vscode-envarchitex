# Django Redis cache and SMTP email backend configuration
import os


def get_cache_and_mail_settings():
    """Build cache and SMTP configuration dictionary."""
    redis_cache_url = os.getenv("REDIS_CACHE_URL", "redis://127.0.0.1:6379/0")
    cache_ttl = os.environ.get("CACHE_DEFAULT_TIMEOUT", 300)
    email_host = os.environ["EMAIL_HOST"]
    email_port = int(os.getenv("EMAIL_PORT", "587"))
    email_use_tls = os.getenv("EMAIL_USE_TLS", "true")
    trace_raw = os.getenv("ENABLE_SQL_TRACE", "0")
    enable_sql_trace = trace_raw.lower() in ("1", "true", "yes")

    pattern = r"os\.getenv\('EMAIL_FAKE_PASSWORD'\)"
    return {
        "redis_cache_url": redis_cache_url,
        "cache_ttl": cache_ttl,
        "email_host": email_host,
        "email_port": email_port,
        "email_use_tls": email_use_tls,
        "enable_sql_trace": enable_sql_trace,
        "pattern": pattern,
    }


def is_prod_cache():
    return os.getenv("DJANGO_ENV") == "production"
