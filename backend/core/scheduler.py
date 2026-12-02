"""Deterministic scheduling engine. Pure functions, no Django imports.

All datetimes are naive local datetimes in the user's timezone; the API layer converts.
Internally time is counted in 15-minute slots of *working* time from the plan start.
"""

import heapq
from collections import deque
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

SLOT = timedelta(minutes=15)
HORIZON_DAYS = 90
INF = float("inf")


class CycleError(ValueError):
    def __init__(self, ids):
        super().__init__(f"Dependency cycle between tasks {ids}")
        self.ids = ids


class WeightsError(ValueError):
    pass


@dataclass(frozen=True)
class TaskIn:
    id: int
    title: str
    duration_hours: float
    deadline: date | None = None
    priority: int = 3
    deps: tuple = ()
    done: bool = False
    project_id: int | None = None


@dataclass(frozen=True)
class SettingsIn:
    day_start: time
    weekly_hours: tuple  # 7 values, Mon..Sun


@dataclass
class Block:
    date: date
    start: datetime
    end: datetime


@dataclass
class Component:
    value: float
    points: float
    max_points: float


@dataclass
class TaskPlan:
    id: int
    title: str
    project_id: int | None
    start: datetime | None
    end: datetime | None
    blocks: list
    score: float
    components: dict
    es: float
    ls: float | None
    slack_hours: float | None
    at_risk: bool
    lateness_hours: float | None
    unscheduled: bool
    explanation: list = field(default_factory=list)


@dataclass
class PlanResult:
    tasks: list
    summary: dict


def round_up(now):
    """Round up to the next 15-minute boundary (unchanged if already on one)."""
    floored = now.replace(minute=now.minute - now.minute % 15, second=0, microsecond=0)
    return floored if floored == now else floored + SLOT


def topo_order(preds):
    """Kahn's algorithm. preds maps id -> set of predecessor ids (all present as keys).

    Returns (order, successors). Raises CycleError naming the ids of one cycle.
    """
    indeg = {t: len(ps) for t, ps in preds.items()}
    succ = {t: [] for t in preds}
    for t, ps in preds.items():
        for p in sorted(ps):
            succ[p].append(t)
    queue = deque(sorted(t for t, d in indeg.items() if d == 0))
    order = []
    while queue:
        t = queue.popleft()
        order.append(t)
        for s in succ[t]:
            indeg[s] -= 1
            if indeg[s] == 0:
                queue.append(s)
    if len(order) < len(preds):
        raise CycleError(_find_cycle(preds, set(preds) - set(order)))
    return order, succ


def _find_cycle(preds, stuck):
    # Every stuck node has a stuck predecessor, so walking backwards must revisit a node.
    node, seen, path = min(stuck), {}, []
    while node not in seen:
        seen[node] = len(path)
        path.append(node)
        node = min(p for p in preds[node] if p in stuck)
    return path[seen[node]:][::-1]


class _Calendar:
    """Working windows from the plan start over the horizon, measured in slots."""

    def __init__(self, settings, blocked_dates, now):
        start = round_up(now)
        self.today = now.date()
        self.windows = []  # (window start, slots), only non-empty windows
        self.cap = {}  # date -> working slots from plan start to the end of that date's window
        total = 0
        for k in range(HORIZON_DAYS):
            d = self.today + timedelta(days=k)
            hours = 0 if d in blocked_dates else settings.weekly_hours[d.weekday()]
            w_start = datetime.combine(d, settings.day_start)
            w_end = w_start + round(float(hours) * 4) * SLOT
            w_start = max(w_start, start)
            if w_end > w_start:
                n = (w_end - w_start) // SLOT
                self.windows.append((w_start, n))
                total += n
            self.cap[d] = total
        self.total = total

    def cap_of(self, d):
        if d < self.today:
            return 0
        # shortcut: deadlines past the horizon get the horizon's total, so their slack is understated; extend the day list if far deadlines matter
        return self.cap.get(d, self.total)


def _clamp01(x):
    return min(max(x, 0.0), 1.0)


def _day(d):
    return f"{d:%a} {d.day} {d:%b}"


def _when(dt):
    return f"{_day(dt)}, {dt:%H:%M}"


def plan(tasks, settings, blocked_dates, weights, now):
    wu, wi, ws = weights["urgency"], weights["importance"], weights["slack"]
    total_w = wu + wi + ws
    if total_w <= 0:
        raise WeightsError("At least one weight must be above 0.")

    open_tasks = {t.id: t for t in tasks if not t.done}
    # Done (or unknown) dependencies count as satisfied.
    preds = {i: {d for d in t.deps if d in open_tasks} for i, t in open_tasks.items()}
    order, succ = topo_order(preds)
    cal = _Calendar(settings, set(blocked_dates), now)
    dur = {i: round(float(t.duration_hours) * 4) for i, t in open_tasks.items()}

    # Step 2: CPM in working slots from the plan start.
    es, ls = {}, {}
    for t in order:
        es[t] = max((es[p] + dur[p] for p in preds[t]), default=0)
    for t in reversed(order):
        dl = open_tasks[t].deadline
        lf = min([cal.cap_of(dl) if dl else INF] + [ls[s] for s in succ[t]])
        ls[t] = lf - dur[t]

    # Step 3: priority score.
    def component(w, v):
        return Component(round(v, 3), round(100 * w * v / total_w, 1), round(100 * w / total_w, 1))

    scores, comps = {}, {}
    for t, task in open_tasks.items():
        slack = (ls[t] - es[t]) / 4
        u = 0.0 if task.deadline is None else 1 - _clamp01((task.deadline - cal.today).days / 14)
        i = (task.priority - 1) / 4
        s = 0.0 if slack == INF else 1 - _clamp01(slack / 40)
        comps[t] = {"urgency": component(wu, u), "importance": component(wi, i), "tightness": component(ws, s)}
        scores[t] = round(sum(c.points for c in comps[t].values()), 1)

    def key(t):
        dl = open_tasks[t].deadline
        return (-scores[t], dl.toordinal() if dl else INF, dur[t], t)

    # Step 4: greedy list scheduling with a single forward-moving cursor.
    remaining = {t: len(preds[t]) for t in order}
    heap = [key(t) for t in order if not remaining[t]]
    heapq.heapify(heap)
    picked, entered, released_by = [], {t: 0 for t in order if not remaining[t]}, {}
    win, off, pos = 0, 0, 0  # cursor: window index, slot offset in it, working slots used
    out, unscheduled = [], set()

    while heap:
        t = heapq.heappop(heap)[-1]
        task = open_tasks[t]
        ready_count = len(heap) + 1
        ranked_below = picked[entered[t]:entered[t] + 2]
        picked.append(t)

        blocks, finish = [], None
        if not preds[t] & unscheduled:
            j, o, need = win, off, dur[t]
            while need and j < len(cal.windows):
                w_start, w_n = cal.windows[j]
                take = min(need, w_n - o)
                b_start = w_start + o * SLOT
                blocks.append(Block(b_start.date(), b_start, b_start + take * SLOT))
                need, o = need - take, o + take
                if o == w_n:
                    j, o = j + 1, 0
            if need:
                blocks = []
            else:
                win, off, pos = j, o, pos + dur[t]
                finish = pos
        if finish is None:
            unscheduled.add(t)

        for s in succ[t]:
            remaining[s] -= 1
            if not remaining[s]:
                entered[s], released_by[s] = len(picked), t
                heapq.heappush(heap, key(s))

        # Step 5: risk, measured in working slots against the deadline's capacity.
        dl = task.deadline
        late = finish - cal.cap_of(dl) if (dl and finish is not None) else 0
        at_risk = finish is None or late > 0
        slack = ls[t] - es[t]
        c = comps[t]

        # Step 6: explanation from fixed templates.
        head = f"Starts {_when(blocks[0].start)}" if blocks else "Not scheduled"
        lines = [
            f"{head} · Score {scores[t]:.1f} = "
            + " + ".join(f"{name} {c[name].points:.1f}/{c[name].max_points:g}" for name in c)
        ]
        if ranked_below:
            lines.append(
                "Was ready earlier but ranked below "
                + " and ".join(f"'{open_tasks[p].title}' ({scores[p]:.1f})" for p in ranked_below)
            )
        elif t in released_by:
            lines.append(f"Waited for '{open_tasks[released_by[t]].title}' to finish")
        elif ready_count > 1:
            lines.append(f"Highest score among {ready_count} ready tasks")
        else:
            lines.append("The only ready task at this point")
        if finish is None:
            lines.append(f"Doesn't fit in the next {HORIZON_DAYS} days of available hours")
        elif dl is None:
            lines.append("No deadline")
        elif at_risk:
            lines.append(
                f"At risk: finishes {late / 4:.1f} h after its deadline ({_day(dl)}). "
                f"Extend the deadline, shorten the task, or add hours before {dl:%a}"
            )
        else:
            lines.append(f"Deadline {_day(dl)}, {-late / 4:.1f} h to spare")

        out.append(
            TaskPlan(
                id=t,
                title=task.title,
                project_id=task.project_id,
                start=blocks[0].start if blocks else None,
                end=blocks[-1].end if blocks else None,
                blocks=blocks,
                score=scores[t],
                components=c,
                es=es[t] / 4,
                ls=None if ls[t] == INF else ls[t] / 4,
                slack_hours=None if slack == INF else slack / 4,
                at_risk=at_risk,
                lateness_hours=None if finish is None else max(late, 0) / 4,
                unscheduled=finish is None,
                explanation=lines,
            )
        )

    placed = [p for p in out if not p.unscheduled]
    last = max(placed, key=lambda p: p.end) if placed else None
    finish_date = last.blocks[-1].date if last else None
    planned = sum(dur[p.id] for p in placed) / 4
    available = cal.cap_of(finish_date) / 4 if finish_date else 0.0
    summary = {
        "planned_hours": planned,
        "available_hours": available,
        "utilization": round(planned / available, 3) if available else 0.0,
        "at_risk_count": sum(p.at_risk for p in out),
        "finish_date": finish_date,
    }
    return PlanResult(tasks=out, summary=summary)
