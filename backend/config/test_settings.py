import os

os.environ.setdefault("SECRET_KEY", "test-only-key")

from .settings import *  # noqa: E402,F403

SECURE_SSL_REDIRECT = False
