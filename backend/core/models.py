from datetime import time
from decimal import Decimal

from django.conf import settings as django_settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

# Keys of the 8-color project palette defined in frontend/src/theme.ts.
PALETTE = ["indigo", "teal", "amber", "rose", "sky", "lime", "violet", "orange"]
MAX_OPEN_TASKS = 500


def validate_quarter(value):
    if (Decimal(value) * 4) % 1:
        raise ValidationError("Must be a multiple of 0.25.")


def default_weekly_hours():
    return [8, 8, 8, 8, 8, 0, 0]


class Project(models.Model):
    owner = models.ForeignKey(django_settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="projects")
    name = models.CharField(max_length=80)
    color = models.CharField(max_length=16, choices=[(c, c) for c in PALETTE], default=PALETTE[0])

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return self.name


class Task(models.Model):
    OPEN, DONE = "todo", "done"

    owner = models.ForeignKey(django_settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tasks")
    # RESTRICT (not PROTECT) so deleting a user still cascades through projects and tasks together.
    project = models.ForeignKey(Project, on_delete=models.RESTRICT, related_name="tasks")
    title = models.CharField(max_length=200)
    notes = models.TextField(blank=True)
    duration_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.25")), MaxValueValidator(Decimal("40")), validate_quarter],
    )
    deadline = models.DateField(null=True, blank=True)
    priority = models.PositiveSmallIntegerField(default=3, validators=[MinValueValidator(1), MaxValueValidator(5)])
    status = models.CharField(max_length=4, choices=[(OPEN, "To do"), (DONE, "Done")], default=OPEN)
    dependencies = models.ManyToManyField("self", symmetrical=False, related_name="dependents", blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        indexes = [
            models.Index(fields=["owner", "status"]),
            models.Index(fields=["owner", "deadline"]),
            models.Index(fields=["owner", "project"]),
        ]

    def __str__(self):
        return self.title


class Settings(models.Model):
    owner = models.OneToOneField(django_settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="settings")
    timezone = models.CharField(max_length=64, default="UTC")
    day_start = models.TimeField(default=time(9, 0))
    weekly_hours = models.JSONField(default=default_weekly_hours)
    weight_urgency = models.PositiveSmallIntegerField(default=5, validators=[MaxValueValidator(10)])
    weight_importance = models.PositiveSmallIntegerField(default=3, validators=[MaxValueValidator(10)])
    weight_slack = models.PositiveSmallIntegerField(default=2, validators=[MaxValueValidator(10)])

    class Meta:
        verbose_name_plural = "settings"

    @property
    def weights(self):
        return {"urgency": self.weight_urgency, "importance": self.weight_importance, "slack": self.weight_slack}


class BlockedDate(models.Model):
    owner = models.ForeignKey(django_settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="blocked_dates")
    date = models.DateField()
    reason = models.CharField(max_length=120, blank=True)

    class Meta:
        ordering = ["date"]
        constraints = [models.UniqueConstraint(fields=["owner", "date"], name="unique_blocked_date_per_owner")]
