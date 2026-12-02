"""Deterministic demo data: a student with free evenings. Deadlines are relative to `today`."""

from datetime import time, timedelta
from decimal import Decimal

from .models import BlockedDate, Project, Settings, Task
from .signals import bump_version

PROJECTS = [("Portfolio site", "indigo"), ("Algorithms course", "teal"), ("Job applications", "amber")]

# key, project index, title, hours, due in days, priority, depends on, done
# Deliberately at risk on any weekday: no two consecutive days hold more than 9 h, and "midterm" needs 10 h
# by tomorrow; "sheet" depends on it with the same deadline. Setup → pages/cases → deploy is the diamond.
TASKS = [
    ("domain", 0, "Buy a domain name", 0.5, 2, 2, (), True),
    ("setup", 0, "Set up repo and hosting", 1.5, 9, 3, (), False),
    ("pages", 0, "Build project pages", 3, 15, 3, ("setup",), False),
    ("cases", 0, "Write two case studies", 2, 15, 3, ("setup",), False),
    ("deploy", 0, "Deploy the portfolio", 1, 18, 4, ("pages", "cases"), False),
    ("polish", 0, "Polish styles and accessibility", 1.5, 21, 2, ("deploy",), False),
    ("lecture", 1, "Watch lecture 9", 1.5, 1, 3, (), True),
    ("midterm", 1, "Midterm revision marathon", 10, 1, 5, (), False),
    ("sheet", 1, "Make a one-page formula sheet", 0.5, 1, 4, ("midterm",), False),
    ("chapter", 1, "Read the graph algorithms chapter", 2, 7, 3, ("lecture",), False),
    ("ps4", 1, "Problem set 4", 3, 9, 5, ("chapter",), False),
    ("dp", 1, "Review dynamic programming", 2, 12, 3, (), False),
    ("ps5", 1, "Problem set 5", 3, 16, 4, ("dp",), False),
    ("proposal", 1, "Final project proposal", 2, 21, 2, (), False),
    ("resume", 2, "Update résumé", 2, 6, 4, (), False),
    ("cover", 2, "Write a cover letter template", 1.5, 8, 4, ("resume",), False),
    ("apply", 2, "Apply to five backend roles", 2, 10, 3, ("cover",), False),
    ("followup", 2, "Follow up with recruiters", 0.5, 14, 2, ("apply",), False),
    ("design", 2, "Practise system design", 3, 17, 3, (), False),
    ("mock", 2, "Mock interview with a friend", 1, 19, 4, ("design",), False),
]


def seed_demo(user, today, timezone="UTC"):
    # The model has one day_start for all days, so the weekend hours also start at 18:00.
    Settings.objects.update_or_create(
        owner=user,
        defaults={
            "timezone": timezone,
            "day_start": time(18, 0),
            "weekly_hours": [3, 3, 3, 3, 3, 6, 2],
            "weight_urgency": 5,
            "weight_importance": 3,
            "weight_slack": 2,
        },
    )
    BlockedDate.objects.update_or_create(owner=user, date=today + timedelta(days=5), defaults={"reason": "Family visit"})
    projects = Project.objects.bulk_create([Project(owner=user, name=n, color=c) for n, c in PROJECTS])
    tasks = Task.objects.bulk_create(
        [
            Task(
                owner=user,
                project=projects[p],
                title=title,
                duration_hours=Decimal(str(hours)),
                deadline=today + timedelta(days=due),
                priority=priority,
                status=Task.DONE if done else Task.OPEN,
            )
            for _, p, title, hours, due, priority, _, done in TASKS
        ]
    )
    by_key = {row[0]: task for row, task in zip(TASKS, tasks)}
    Through = Task.dependencies.through
    Through.objects.bulk_create(
        [Through(from_task=by_key[key], to_task=by_key[dep]) for key, *_, deps, _ in TASKS for dep in deps]
    )
    bump_version(user.id)
