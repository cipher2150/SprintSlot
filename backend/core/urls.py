from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("projects", views.ProjectViewSet, basename="project")
router.register("tasks", views.TaskViewSet, basename="task")
router.register("blocked-dates", views.BlockedDateViewSet, basename="blocked-date")

urlpatterns = [
    path("health/", views.HealthView.as_view()),
    path("auth/guest/", views.GuestView.as_view()),
    path("settings/", views.SettingsView.as_view()),
    path("schedule/", views.ScheduleView.as_view()),
    path("schedule/today/", views.TodayView.as_view()),
    *router.urls,
]
