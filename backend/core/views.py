import hashlib
import json
import math
import secrets
import time
from dataclasses import asdict
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework import filters, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError
from rest_framework.generics import RetrieveUpdateAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import scheduler
from .demo import seed_demo
from .models import BlockedDate, Project, Settings, Task
from .serializers import (
    BlockedDateSerializer,
    GuestSerializer,
    ProjectSerializer,
    SettingsSerializer,
    TaskSerializer,
    WeightsSerializer,
)
from .signals import data_version

PLAN_TTL = 15 * 60


def get_settings(user):
    return Settings.objects.get_or_create(owner=user)[0]


class HealthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"status": "ok"})


class GuestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "guest"

    def post(self, request):
        body = GuestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        tz = body.validated_data["timezone"]
        with transaction.atomic():
            user = get_user_model().objects.create_user(f"guest_{secrets.token_hex(6)}")
            seed_demo(user, timezone.now().astimezone(ZoneInfo(tz)).date(), tz)
            token = Token.objects.create(user=user)
        return Response({"token": token.key}, status=201)


class OwnedViewSet(viewsets.ModelViewSet):
    def get_queryset(self):
        return self.queryset.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class ProjectViewSet(OwnedViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer

    def perform_destroy(self, instance):
        if instance.tasks.exists():
            raise ValidationError({"detail": "Move or delete this project's tasks first."})
        instance.delete()


class TaskPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 500


class TaskViewSet(OwnedViewSet):
    queryset = Task.objects.prefetch_related("dependencies")
    serializer_class = TaskSerializer
    pagination_class = TaskPagination
    filter_backends = [filters.SearchFilter]
    search_fields = ["title", "notes"]

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        if "project" in params:
            if not params["project"].isdigit():
                raise ValidationError({"project": ["Must be a project id."]})
            qs = qs.filter(project_id=params["project"])
        if "status" in params:
            qs = qs.filter(status=params["status"])
        return qs


class BlockedDateViewSet(OwnedViewSet):
    queryset = BlockedDate.objects.all()
    serializer_class = BlockedDateSerializer


class SettingsView(RetrieveUpdateAPIView):
    serializer_class = SettingsSerializer

    def get_object(self):
        return get_settings(self.request.user)


def _plan_json(result, tz):
    def iso(dt):
        return dt.replace(tzinfo=tz).isoformat() if dt else None

    tasks = []
    for p in result.tasks:
        row = asdict(p)
        row.update(
            start=iso(p.start),
            end=iso(p.end),
            blocks=[{"date": b.date, "start": iso(b.start), "end": iso(b.end)} for b in p.blocks],
        )
        tasks.append(row)
    return {"tasks": tasks, "summary": result.summary}


def _compute(user, settings, weights, tz, now):
    tasks = Task.objects.filter(owner=user, status=Task.OPEN).select_related("project").prefetch_related("dependencies")
    blocked = set(BlockedDate.objects.filter(owner=user).values_list("date", flat=True))
    inputs = [
        scheduler.TaskIn(
            id=t.id,
            title=t.title,
            duration_hours=t.duration_hours,
            deadline=t.deadline,
            priority=t.priority,
            deps=tuple(d.id for d in t.dependencies.all()),
            project_id=t.project_id,
        )
        for t in tasks
    ]
    try:
        result = scheduler.plan(
            inputs,
            scheduler.SettingsIn(settings.day_start, tuple(settings.weekly_hours)),
            blocked,
            weights,
            now.astimezone(tz).replace(tzinfo=None),
        )
    except scheduler.WeightsError as e:
        raise ValidationError({"weights": [str(e)]})
    except scheduler.CycleError as e:
        titles = {t.id: t.title for t in inputs}
        raise ValidationError({"detail": "Dependency cycle: " + " → ".join(titles[i] for i in e.ids)})
    return _plan_json(result, tz)


def get_schedule(request):
    """Returns (plan payload, meta). The plan is cached per data version, weights and 15-minute slot."""
    started = time.perf_counter()
    user, settings = request.user, get_settings(request.user)
    query = WeightsSerializer(data=request.query_params)
    query.is_valid(raise_exception=True)
    weights = {**settings.weights, **query.validated_data}
    tz, now = ZoneInfo(settings.timezone), timezone.now()
    # The plan starts at now rounded up to 15 minutes, so every "now" with the same ceiling yields the same plan.
    now_slot = math.ceil(now.timestamp() / 900)
    digest = hashlib.sha1(json.dumps(sorted(weights.items())).encode()).hexdigest()[:12]
    key = f"sched:{user.id}:{data_version(user.id)}:{digest}:{now_slot}"
    payload = cache.get(key)
    status = "hit" if payload is not None else "miss"
    if payload is None:
        payload = _compute(user, settings, weights, tz, now)
        cache.set(key, payload, PLAN_TTL)
    meta = {
        "cache": status,
        "ms": round((time.perf_counter() - started) * 1000, 2),
        "count": len(payload["tasks"]),
        "weights": weights,
        "now": now.astimezone(tz).isoformat(),
    }
    return payload, meta


class ScheduleView(APIView):
    def get(self, request):
        payload, meta = get_schedule(request)
        return Response({**payload, "meta": meta})


class TodayView(APIView):
    def get(self, request):
        payload, meta = get_schedule(request)
        today = meta["now"][:10]
        projects = {p.id: p for p in Project.objects.filter(owner=request.user)}
        blocks = [
            {
                "task_id": t["id"],
                "title": t["title"],
                "project": ProjectSerializer(projects[t["project_id"]]).data,
                "status": Task.OPEN,  # the plan only contains open tasks
                "at_risk": t["at_risk"],
                "start": b["start"],
                "end": b["end"],
            }
            for t in payload["tasks"]
            for b in t["blocks"]
            if b["date"].isoformat() == today
        ]
        blocks.sort(key=lambda b: b["start"])
        return Response({"date": today, "blocks": blocks, "meta": meta})
