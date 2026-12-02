from django.contrib import admin

from .models import BlockedDate, Project, Settings, Task

admin.site.register([Project, Task, Settings, BlockedDate])
