from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone
from rest_framework.authtoken.models import Token

from core.demo import seed_demo
from core.models import BlockedDate, Project, Settings, Task


class Command(BaseCommand):
    help = "Create (or reset) a user with the demo data. Replaces that user's tasks, projects and blocked dates."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)

    def handle(self, *args, username, **options):
        user, _ = get_user_model().objects.get_or_create(username=username)
        Task.objects.filter(owner=user).delete()
        Project.objects.filter(owner=user).delete()
        BlockedDate.objects.filter(owner=user).delete()
        existing = Settings.objects.filter(owner=user).first()
        tz = existing.timezone if existing else "UTC"
        seed_demo(user, timezone.now().astimezone(ZoneInfo(tz)).date(), tz)
        token, _ = Token.objects.get_or_create(user=user)
        self.stdout.write(self.style.SUCCESS(f"Seeded demo data for {username}. API token: {token.key}"))
