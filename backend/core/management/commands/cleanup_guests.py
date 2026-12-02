from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone


class Command(BaseCommand):
    help = "Delete guest users (and all their data) older than --hours."

    def add_arguments(self, parser):
        parser.add_argument("--hours", type=int, default=24)

    def handle(self, *args, hours, **options):
        cutoff = timezone.now() - timedelta(hours=hours)
        guests = get_user_model().objects.filter(username__startswith="guest_", date_joined__lt=cutoff)
        count = guests.count()
        guests.delete()
        self.stdout.write(self.style.SUCCESS(f"Deleted {count} guest user(s) older than {hours} h."))
