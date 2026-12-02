from datetime import datetime, timezone

import pytest
from django.core.cache import cache
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from core.models import Project, Task

FROZEN = datetime(2024, 12, 2, 8, 0, tzinfo=timezone.utc)  # Monday morning, mid-slot safe


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


@pytest.fixture
def frozen(monkeypatch):
    """Pin 'now' so cache tests never straddle a 15-minute slot."""
    monkeypatch.setattr("django.utils.timezone.now", lambda: FROZEN)
    return FROZEN


@pytest.fixture
def make_client(db, django_user_model):
    def make(username):
        user = django_user_model.objects.create_user(username)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {Token.objects.create(user=user).key}")
        client.user = user
        return client

    return make


@pytest.fixture
def alice(make_client):
    return make_client("alice")


@pytest.fixture
def bob(make_client):
    return make_client("bob")


@pytest.fixture
def make_task():
    def make(user, title="Task", project=None, **kw):
        project = project or Project.objects.get_or_create(owner=user, name="Default")[0]
        kw.setdefault("duration_hours", 1)
        return Task.objects.create(owner=user, project=project, title=title, **kw)

    return make
