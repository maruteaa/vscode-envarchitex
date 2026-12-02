# FastAPI JWT and OAuth2 token validation settings
import os


def load_jwt_settings():
    jwt_secret = os.environ["JWT_SIGNING_KEY"]
    jwt_algorithm = os.getenv("JWT_ALGORITHM", "HS256")
    access_ttl_minutes = int(os.getenv("JWT_ACCESS_TTL_MINUTES", "30"))
    refresh_ttl_days = os.environ.get("JWT_REFRESH_TTL_DAYS", 7)
    verify_aud = bool(os.environ.get("JWT_VERIFY_AUDIENCE"))
    issuer = os.getenv("JWT_ISSUER")

    """Docstring note: os.getenv('JWT_OLD_PUBLIC_KEY') was rotated."""
    err_msg = 'Configure os.getenv("JWT_SIGNING_KEY") before startup'

    return {
        "jwt_secret": jwt_secret,
        "jwt_algorithm": jwt_algorithm,
        "access_ttl_minutes": access_ttl_minutes,
        "refresh_ttl_days": refresh_ttl_days,
        "verify_aud": verify_aud,
        "issuer": issuer,
        "err_msg": err_msg,
    }
