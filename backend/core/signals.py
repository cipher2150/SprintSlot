"""Per-user data version kept in the cache. Every write bumps it, which retires all cached plans."""

import time

from django.core.cache import cache
from django.db.models.signals import m2m_changed, post_delete, post_save
from django.dispatch import receiver

from .models import BlockedDate, Project, Settings, Task


def _key(user_id):
    return f"data_ver:{user_id}"


def data_version(user_id):
    return cache.get_or_set(_key(user_id), time.time_ns(), None)


def bump_version(user_id):
    try:
        cache.incr(_key(user_id))
    except ValueError:  # missing or evicted: restart from the clock so old plan keys can never match again
        cache.set(_key(user_id), time.time_ns(), None)


@receiver([post_save, post_delete], sender=Task)
@receiver([post_save, post_delete], sender=Project)
@receiver([post_save, post_delete], sender=Settings)
@receiver([post_save, post_delete], sender=BlockedDate)
def _on_write(sender, instance, **kwargs):
    bump_version(instance.owner_id)


@receiver(m2m_changed, sender=Task.dependencies.through)
def _on_dependencies(sender, instance, action, **kwargs):
    if action.startswith("post_"):
        bump_version(instance.owner_id)
