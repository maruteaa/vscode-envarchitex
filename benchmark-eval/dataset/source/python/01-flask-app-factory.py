"""Flask application factory and core WSGI settings.
Legacy note: os.environ['FLASK_OLD_SECRET'] is no longer read here.
"""
import os


def create_app_config():
    secret_key = os.environ["FLASK_SECRET_KEY"]
    debug_mode = os.getenv("FLASK_DEBUG", "false") == "true"
    port = int(os.getenv("FLASK_RUN_PORT", "5000"))
    sqlalchemy_uri = os.environ.get("SQLALCHEMY_DATABASE_URI", "sqlite:///app.db")
    max_content_mb = int(os.environ.get("MAX_CONTENT_MB", 16))
    session_cookie_secure = os.getenv("SESSION_COOKIE_SECURE", "True")

    # Example reference in comment: os.getenv('FLASK_UNUSED_HINT')
    help_text = "Set os.environ['FLASK_DOCS_EXAMPLE'] in production"

    return {
        "SECRET_KEY": secret_key,
        "DEBUG": debug_mode,
        "PORT": port,
        "SQLALCHEMY_DATABASE_URI": sqlalchemy_uri,
        "MAX_CONTENT_MB": max_content_mb,
        "SESSION_COOKIE_SECURE": session_cookie_secure,
        "HELP": help_text,
    }


def is_flask_debug():
    return os.getenv("FLASK_DEBUG", "false") == "true"
