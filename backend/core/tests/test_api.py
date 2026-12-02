from datetime import timedelta

import pytest

from core.models import Project, Settings, Task


def test_health_needs_no_auth(client):
    assert client.get("/api/health/").json() == {"status": "ok"}


def test_endpoints_require_auth(client, db):
    for url in ["/api/tasks/", "/api/projects/", "/api/settings/", "/api/schedule/", "/api/blocked-dates/"]:
        assert client.get(url).status_code == 401


def test_guest_login_seeds_demo(client, db):
    res = client.post("/api/auth/guest/", {"timezone": "Europe/Berlin"}, content_type="application/json")
    assert res.status_code == 201 and res.json()["token"]
    task = Task.objects.select_related("owner").first()
    assert task.owner.username.startswith("guest_")
    assert Settings.objects.get(owner=task.owner).timezone == "Europe/Berlin"
    assert Project.objects.filter(owner=task.owner).count() == 3
    assert Task.objects.filter(owner=task.owner, status="done").count() == 2


def test_guest_rejects_unknown_timezone(client, db):
    res = client.post("/api/auth/guest/", {"timezone": "Mars/Base"}, content_type="application/json")
    assert res.status_code == 400 and "timezone" in res.json()


def test_guest_is_throttled(client, db):
    codes = [client.post("/api/auth/guest/").status_code for _ in range(11)]
    assert codes == [201] * 10 + [429]


def test_users_cannot_see_or_touch_each_others_data(alice, bob, make_task):
    task = make_task(alice.user, "Secret")
    project = task.project
    blocked = alice.post("/api/blocked-dates/", {"date": "2030-01-01"}).json()

    assert bob.get("/api/tasks/").json()["count"] == 0
    assert bob.get("/api/projects/").json() == []
    assert bob.get("/api/blocked-dates/").json() == []
    assert bob.get(f"/api/tasks/{task.id}/").status_code == 404
    assert bob.patch(f"/api/tasks/{task.id}/", {"title": "pwned"}).status_code == 404
    assert bob.delete(f"/api/tasks/{task.id}/").status_code == 404
    assert bob.delete(f"/api/projects/{project.id}/").status_code == 404
    assert bob.delete(f"/api/blocked-dates/{blocked['id']}/").status_code == 404
    # Bob cannot attach his task to Alice's project or make it depend on Alice's task.
    res = bob.post("/api/tasks/", {"title": "x", "project": project.id, "duration_hours": 1})
    assert res.status_code == 400 and "project" in res.json()
    own = Project.objects.create(owner=bob.user, name="Bob's")
    res = bob.post("/api/tasks/", {"title": "x", "project": own.id, "duration_hours": 1, "dependencies": [task.id]},
                   format="json")
    assert res.status_code == 400 and "dependencies" in res.json()
    assert bob.get("/api/schedule/").json()["tasks"] == []
    task.refresh_from_db()
    assert task.title == "Secret"


def test_dependency_cycle_is_rejected_with_titles(alice, make_task):
    a = make_task(alice.user, "Design DB schema")
    b = make_task(alice.user, "Write API")
    c = make_task(alice.user, "Write tests")
    b.dependencies.set([a])
    c.dependencies.set([b])
    res = alice.patch(f"/api/tasks/{a.id}/", {"dependencies": [c.id]}, format="json")
    assert res.status_code == 400
    body = res.json()
    assert sorted(body["cycle"]) == ["Design DB schema", "Write API", "Write tests"]
    assert "cycle" in body["dependencies"][0]
    assert list(a.dependencies.all()) == []


def test_task_cannot_depend_on_itself(alice, make_task):
    a = make_task(alice.user)
    res = alice.patch(f"/api/tasks/{a.id}/", {"dependencies": [a.id]}, format="json")
    assert res.status_code == 400 and "dependencies" in res.json()


def test_task_field_validation(alice):
    project = Project.objects.create(owner=alice.user, name="P")
    res = alice.post("/api/tasks/", {"title": "x", "project": project.id, "duration_hours": 0.3, "priority": 6})
    assert res.status_code == 400 and {"duration_hours", "priority"} <= res.json().keys()
    res = alice.post("/api/tasks/", {"title": "x", "project": project.id, "duration_hours": 0.75, "priority": 5})
    assert res.status_code == 201 and res.json()["duration_hours"] == 0.75


def test_open_task_limit(alice, make_task):
    project = Project.objects.create(owner=alice.user, name="P")
    Task.objects.bulk_create(
        [Task(owner=alice.user, project=project, title=f"t{i}", duration_hours=1) for i in range(500)]
    )
    res = alice.post("/api/tasks/", {"title": "one too many", "project": project.id, "duration_hours": 1})
    assert res.status_code == 400
    done = make_task(alice.user, status="done", project=project)
    assert alice.patch(f"/api/tasks/{done.id}/", {"title": "renamed"}).status_code == 200
    assert alice.patch(f"/api/tasks/{done.id}/", {"status": "todo"}).status_code == 400


def test_task_filters_search_and_pagination(alice, make_task):
    other = Project.objects.create(owner=alice.user, name="Other")
    for i in range(55):
        make_task(alice.user, f"Task {i}")
    make_task(alice.user, "Find the needle", project=other, status="done")
    page = alice.get("/api/tasks/").json()
    assert page["count"] == 56 and len(page["results"]) == 50
    assert alice.get("/api/tasks/?status=done").json()["count"] == 1
    assert alice.get(f"/api/tasks/?project={other.id}").json()["count"] == 1
    assert alice.get("/api/tasks/?search=needle").json()["results"][0]["title"] == "Find the needle"
    assert alice.get("/api/tasks/?project=abc").status_code == 400


def test_project_with_tasks_cannot_be_deleted(alice, make_task):
    task = make_task(alice.user)
    assert alice.delete(f"/api/projects/{task.project_id}/").status_code == 400
    empty = alice.post("/api/projects/", {"name": "Empty", "color": "teal"}).json()
    assert alice.delete(f"/api/projects/{empty['id']}/").status_code == 204
    assert alice.post("/api/projects/", {"name": "Bad", "color": "neon"}).status_code == 400


def test_settings_validation(alice):
    assert alice.get("/api/settings/").json()["weekly_hours"] == [8, 8, 8, 8, 8, 0, 0]
    cases = [
        ({"weekly_hours": [8] * 6}, "weekly_hours"),
        ({"weekly_hours": [8, 8, 8, 8, 8, 0, 0.3]}, "weekly_hours"),
        ({"day_start": "20:00", "weekly_hours": [6] * 7}, "weekly_hours"),
        ({"day_start": "09:10"}, "day_start"),
        ({"timezone": "Nowhere/City"}, "timezone"),
        ({"weight_urgency": 11}, "weight_urgency"),
        ({"weight_urgency": 0, "weight_importance": 0, "weight_slack": 0}, "non_field_errors"),
    ]
    for body, field in cases:
        res = alice.patch("/api/settings/", body, format="json")
        assert res.status_code == 400 and field in res.json(), body
    res = alice.put("/api/settings/", {"timezone": "Asia/Kolkata", "day_start": "18:00", "weekly_hours": [6] * 7,
                                       "weight_urgency": 1, "weight_importance": 0, "weight_slack": 0}, format="json")
    assert res.status_code == 200 and res.json()["day_start"] == "18:00:00"


def test_blocked_dates_are_unique_per_user(alice, bob):
    assert alice.post("/api/blocked-dates/", {"date": "2030-01-01", "reason": "Trip"}).status_code == 201
    assert alice.post("/api/blocked-dates/", {"date": "2030-01-01"}).status_code == 400
    assert bob.post("/api/blocked-dates/", {"date": "2030-01-01"}).status_code == 201


def test_schedule_weights_are_validated(alice, make_task):
    make_task(alice.user)
    res = alice.get("/api/schedule/?urgency=11&slack=x")
    assert res.status_code == 400 and {"urgency", "slack"} <= res.json().keys()
    res = alice.get("/api/schedule/?urgency=0&importance=0&slack=0")
    assert res.status_code == 400 and "weights" in res.json()
    meta = alice.get("/api/schedule/?urgency=1").json()["meta"]
    assert meta["weights"] == {"urgency": 1, "importance": 3, "slack": 2}


@pytest.mark.parametrize("n", [5, 100])
def test_schedule_query_count_is_constant(alice, django_assert_num_queries, n):
    user = alice.user
    Settings.objects.create(owner=user)
    project = Project.objects.create(owner=user, name="P")
    tasks = Task.objects.bulk_create(
        [Task(owner=user, project=project, title=f"t{i}", duration_hours=1) for i in range(n)]
    )
    Through = Task.dependencies.through
    Through.objects.bulk_create([Through(from_task=tasks[i], to_task=tasks[i - 1]) for i in range(1, n)])
    # token lookup, settings, open tasks, their dependencies, blocked dates
    with django_assert_num_queries(5):
        res = alice.get("/api/schedule/")
    meta = res.json()["meta"]
    assert meta["cache"] == "miss" and meta["count"] == n
    with django_assert_num_queries(2):  # token, settings
        assert alice.get("/api/schedule/").json()["meta"]["cache"] == "hit"


def test_schedule_cache_hits_and_is_invalidated_by_every_kind_of_write(alice, make_task, frozen):
    a = make_task(alice.user, "A")
    b = make_task(alice.user, "B")

    def cache_status():
        return alice.get("/api/schedule/").json()["meta"]["cache"]

    def assert_miss_then_hit():
        assert cache_status() == "miss"
        assert cache_status() == "hit"

    assert_miss_then_hit()
    alice.patch(f"/api/tasks/{a.id}/", {"title": "A2"})
    assert_miss_then_hit()
    alice.patch(f"/api/tasks/{b.id}/", {"dependencies": [a.id]}, format="json")
    assert_miss_then_hit()
    b.dependencies.clear()
    assert_miss_then_hit()
    alice.patch("/api/settings/", {"day_start": "08:00"}, format="json")
    assert_miss_then_hit()
    alice.post("/api/blocked-dates/", {"date": "2030-01-01"})
    assert_miss_then_hit()
    alice.post("/api/projects/", {"name": "New"})
    assert_miss_then_hit()
    assert alice.get("/api/schedule/?urgency=9").json()["meta"]["cache"] == "miss"


def test_schedule_uses_a_new_cache_entry_each_15_minute_slot(alice, make_task, monkeypatch, frozen):
    make_task(alice.user)
    assert alice.get("/api/schedule/").json()["meta"]["cache"] == "miss"
    monkeypatch.setattr("django.utils.timezone.now", lambda: frozen + timedelta(minutes=15))
    assert alice.get("/api/schedule/").json()["meta"]["cache"] == "miss"


def test_today_lists_todays_blocks(alice, make_task, frozen):
    make_task(alice.user, "Today's work", duration_hours=2)
    body = alice.get("/api/schedule/today/").json()
    assert body["date"] == "2024-12-02"
    [block] = body["blocks"]
    assert block["title"] == "Today's work" and block["status"] == "todo" and block["project"]["name"] == "Default"
    assert block["start"] == "2024-12-02T09:00:00+00:00" and block["end"] == "2024-12-02T11:00:00+00:00"


def test_guest_accepts_legacy_timezone_alias(client, db):
    # Browsers may report backward-compatible names that slim Debian images no longer ship.
    res = client.post("/api/auth/guest/", {"timezone": "Asia/Calcutta"}, content_type="application/json")
    assert res.status_code == 201
