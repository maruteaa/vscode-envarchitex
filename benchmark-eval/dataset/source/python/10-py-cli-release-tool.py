# Python release automation CLI tool configuration
import os


def load_release_tool_env():
    """Read PyPI token, tag prefix, and dry-run controls."""
    pypi_token = os.environ["PYPI_API_TOKEN"]
    sign_artifacts = bool(os.getenv("RELEASE_SIGN_ARTIFACTS"))
    parallel_uploads = int(os.environ.get("RELEASE_PARALLEL_UPLOADS", "2"))
    tag_prefix = os.getenv("RELEASE_TAG_PREFIX", "v")
    skip_existing = os.environ.get("RELEASE_SKIP_EXISTING", "False")

    # Comment trap: os.environ['TWINE_LEGACY_PASSWORD']
    help_line = "Export os.getenv('PYPI_REPOSITORY_URL') for TestPyPI"

    return {
        "pypi_token": pypi_token,
        "sign_artifacts": sign_artifacts,
        "parallel_uploads": parallel_uploads,
        "tag_prefix": tag_prefix,
        "skip_existing": skip_existing,
        "help_line": help_line,
    }


def should_verify_release_ssl():
    return os.getenv("CLI_VERIFY_SSL", "true") == "true"
