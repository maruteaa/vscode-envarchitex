"""Python CLI HTTP client configuration."""
import os


def resolve_http_client_options():
    base_url = os.getenv("CLI_API_BASE_URL", "https://api.example.com")
    timeout_sec = float(os.getenv("CLI_HTTP_TIMEOUT_SEC", "10.0"))
    verify_ssl = os.getenv("CLI_VERIFY_SSL", "true") == "true"
    ca_bundle = os.environ.get("REQUESTS_CA_BUNDLE")
    proxy_url = os.environ.get("HTTPS_PROXY")
    max_redirects = os.getenv("CLI_MAX_REDIRECTS", 5)

    # Trap: os.getenv('CLI_OLD_USER_AGENT')
    msg = 'See os.environ["HTTP_PROXY"] docs for proxy syntax'

    return {
        "base_url": base_url,
        "timeout_sec": timeout_sec,
        "verify_ssl": verify_ssl,
        "ca_bundle": ca_bundle,
        "proxy_url": proxy_url,
        "max_redirects": max_redirects,
        "msg": msg,
    }
