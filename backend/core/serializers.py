from functools import cache
from zoneinfo import available_timezones

from rest_framework import serializers

from .models import MAX_OPEN_TASKS, BlockedDate, Project, Settings, Task
from .scheduler import CycleError, topo_order


@cache
def timezones():
    return frozenset(available_timezones())


def validate_timezone(value):
    if value not in timezones():
        raise serializers.ValidationError("Unknown timezone.")
    return value


class OwnedSerializer(serializers.ModelSerializer):
    """Limits every related-object choice to the requesting user's own rows."""

    owned_fields = ()

    def get_fields(self):
        fields = super().get_fields()
        user = self.context["request"].user
        for name in self.owned_fields:
            field = fields[name]
            target = field.child_relation if hasattr(field, "child_relation") else field
            target.queryset = target.queryset.model.objects.filter(owner=user)
        return fields


class ProjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = Project
        fields = ["id", "name", "color"]


class TaskSerializer(OwnedSerializer):
    owned_fields = ("project", "dependencies")

    class Meta:
        model = Task
        fields = [
            "id", "project", "title", "notes", "duration_hours", "deadline",
            "priority", "status", "dependencies", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        user = self.context["request"].user
        task = self.instance
        status = attrs.get("status", task.status if task else Task.OPEN)
        reopening = status == Task.OPEN and (task is None or task.status == Task.DONE)
        if reopening and Task.objects.filter(owner=user, status=Task.OPEN).count() >= MAX_OPEN_TASKS:
            raise serializers.ValidationError(f"You can have at most {MAX_OPEN_TASKS} open tasks.")

        deps = attrs.get("dependencies")
        if deps is not None and task is not None:
            if task in deps:
                raise serializers.ValidationError({"dependencies": ["A task cannot depend on itself."]})
            self._check_cycle(user, task, {d.id for d in deps})
        return attrs

    def _check_cycle(self, user, task, new_deps):
        edges = Task.dependencies.through.objects.filter(from_task__owner=user).values_list("from_task_id", "to_task_id")
        preds = {t: set() for t in Task.objects.filter(owner=user).values_list("id", flat=True)}
        for frm, to in edges:
            preds[frm].add(to)
        preds[task.id] = new_deps
        try:
            topo_order(preds)
        except CycleError as e:
            titles = dict(Task.objects.filter(id__in=e.ids).values_list("id", "title"))
            names = [titles[i] for i in e.ids]
            raise serializers.ValidationError(
                {"dependencies": ["This would create a cycle: " + " → ".join(names + names[:1])], "cycle": names}
            )


class SettingsSerializer(serializers.ModelSerializer):
    timezone = serializers.CharField(validators=[validate_timezone])

    class Meta:
        model = Settings
        fields = ["timezone", "day_start", "weekly_hours", "weight_urgency", "weight_importance", "weight_slack"]

    def validate_day_start(self, value):
        if value.minute % 15 or value.second or value.microsecond:
            raise serializers.ValidationError("Use a multiple of 15 minutes.")
        return value

    def validate_weekly_hours(self, value):
        ok = isinstance(value, list) and len(value) == 7 and all(
            isinstance(h, (int, float)) and not isinstance(h, bool) and 0 <= h <= 16 and (h * 4) % 1 == 0 for h in value
        )
        if not ok:
            raise serializers.ValidationError("Give 7 values (Mon..Sun), each 0–16 in steps of 0.25.")
        return value

    def validate(self, attrs):
        merged = {f: attrs.get(f, getattr(self.instance, f, None)) for f in self.Meta.fields}
        start = merged["day_start"]
        if start.hour * 60 + start.minute + max(merged["weekly_hours"]) * 60 > 24 * 60:
            raise serializers.ValidationError({"weekly_hours": ["Day start plus hours must not pass midnight."]})
        if merged["weight_urgency"] + merged["weight_importance"] + merged["weight_slack"] == 0:
            raise serializers.ValidationError("At least one weight must be above 0.")
        return attrs


class BlockedDateSerializer(serializers.ModelSerializer):
    class Meta:
        model = BlockedDate
        fields = ["id", "date", "reason"]

    def validate_date(self, value):
        taken = BlockedDate.objects.filter(owner=self.context["request"].user, date=value)
        if self.instance:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError("This date is already blocked.")
        return value


class GuestSerializer(serializers.Serializer):
    timezone = serializers.CharField(default="UTC", validators=[validate_timezone])


class WeightsSerializer(serializers.Serializer):
    urgency = serializers.IntegerField(min_value=0, max_value=10, required=False)
    importance = serializers.IntegerField(min_value=0, max_value=10, required=False)
    slack = serializers.IntegerField(min_value=0, max_value=10, required=False)
