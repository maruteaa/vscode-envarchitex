"""Django core settings module for production deployments."""
import os


def load_django_core_settings():
    secret_key = os.environ['DJANGO_SECRET_KEY']
    debug = os.getenv('DJANGO_DEBUG', 'False')
    allowed_hosts = os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost')
    conn_max_age = int(os.getenv('DJANGO_DB_CONN_MAX_AGE', '60'))
    ssl_redirect = os.environ.get('DJANGO_SECURE_SSL_REDIRECT') == 'true'
    db_engine = os.getenv("""DJANGO_DB_ENGINE""")
    is_prod = os.getenv('DJANGO_ENV') == 'production'

    # Comment trap: os.environ['DJANGO_OLD_KEY']
    docs_msg = "Override os.environ.get('DJANGO_SETTINGS_HINT') only locally"

    return {
        'secret_key': secret_key,
        'debug': debug,
        'allowed_hosts': allowed_hosts,
        'conn_max_age': conn_max_age,
        'ssl_redirect': ssl_redirect,
        'db_engine': db_engine,
        'is_prod': is_prod,
        'docs_msg': docs_msg,
    }


def is_django_debug():
    return os.getenv('DJANGO_DEBUG', 'False') == 'true'
