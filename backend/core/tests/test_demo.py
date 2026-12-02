import time as clock
from datetime import date, datetime, time, timedelta, timezone

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command

from core.demo import seed_demo
from core.models import Settings, Task
from core.views import _compute

TODAY = date(2024, 12, 2)


@pytest.fixture
def guest(client, db):
    token = client.post("/api/auth/guest/", {"timezone": "UTC"}, content_type="application/json").json()["token"]
    client.defaults["HTTP_AUTHORIZATION"] = f"Token {token}"
    return client


def test_seed_is_fast_and_deterministic(django_user_model, db):
    rows = []
    for name in ("one", "two"):
        user = django_user_model.objects.create_user(name)
        started = clock.perf_counter()
        seed_demo(user, TODAY)
        assert clock.perf_counter() - started < 1.0
        rows.append(list(Task.objects.filter(owner=user).values_list("title", "deadline", "priority", "status")))
    assert rows[0] == rows[1] and len(rows[0]) == 20


def test_demo_has_at_least_two_tasks_at_risk_on_any_signup_day(django_user_model, db):
    for day in range(7):  # signing up on every weekday, early and late in the day
        today = TODAY + timedelta(days=day)
        user = django_user_model.objects.create_user(f"student{day}")
        seed_demo(user, today)
        settings = Settings.objects.get(owner=user)
        for hour in (8, 19, 23):
            now = datetime.combine(today, time(hour), tzinfo=timezone.utc)
            plan = _compute(user, settings, settings.weights, timezone.utc, now)
            assert plan["summary"]["at_risk_count"] >= 2, now


def test_guest_schedule_respects_windows_and_dependencies(guest):
    body = guest.get("/api/schedule/").json()
    settings = guest.get("/api/settings/").json()
    blocked = {b["date"] for b in guest.get("/api/blocked-dates/").json()}
    by_id = {t["id"]: t for t in body["tasks"]}
    assert body["summary"]["at_risk_count"] >= 2
    for t in body["tasks"]:
        assert len(t["explanation"]) == 3
        for b in t["blocks"]:
            start, end = datetime.fromisoformat(b["start"]), datetime.fromisoformat(b["end"])
            window_start = datetime.combine(start.date(), time(18), tzinfo=start.tzinfo)
            hours = settings["weekly_hours"][start.weekday()]
            assert b["date"] not in blocked and window_start <= start < end <= window_start + timedelta(hours=hours)
    for task in guest.get("/api/tasks/?status=todo").json()["results"]:
        for dep in task["dependencies"]:
            if dep in by_id and by_id[task["id"]]["start"]:
                assert by_id[dep]["end"] <= by_id[task["id"]]["start"]


def test_seed_demo_command_replaces_data(db, capsys):
    call_command("seed_demo", username="demo")
    call_command("seed_demo", username="demo")
    user = get_user_model().objects.get(username="demo")
    assert Task.objects.filter(owner=user).count() == 20
    assert "API token" in capsys.readouterr().out


def test_cleanup_guests_deletes_old_guests_and_their_data(guest):
    User = get_user_model()
    User.objects.create_user("regular")
    User.objects.filter(username__startswith="guest_").update(date_joined=datetime(2020, 1, 1, tzinfo=timezone.utc))
    call_command("cleanup_guests", hours=24)
    assert list(User.objects.values_list("username", flat=True)) == ["regular"]
    assert Task.objects.count() == 0
