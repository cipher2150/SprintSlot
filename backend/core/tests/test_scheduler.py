import random
import time as clock
from datetime import date, datetime, time, timedelta

import pytest

from core.scheduler import CycleError, SettingsIn, TaskIn, WeightsError, plan, topo_order

MON = date(2024, 12, 2)  # a Monday
NOW = datetime(2024, 12, 2, 9, 0)
EIGHT = SettingsIn(time(9), (8,) * 7)
W = {"urgency": 5, "importance": 3, "slack": 2}


def T(id, hours=2, **kw):
    return TaskIn(id=id, title=kw.pop("title", f"T{id}"), duration_hours=hours, **kw)


def run(tasks, settings=EIGHT, blocked=(), weights=W, now=NOW):
    return {p.id: p for p in plan(tasks, settings, blocked, weights, now).tasks}


def first(tasks):
    return min(run(tasks).values(), key=lambda p: p.start).id


def at(day_offset, hh, mm=0):
    return datetime.combine(MON + timedelta(days=day_offset), time(hh, mm))


def test_topological_order_respects_dependencies():
    assert topo_order({3: {2}, 2: {1}, 1: set()})[0] == [1, 2, 3]
    p = run([T(3, deps=(2,)), T(2, deps=(1,)), T(1)])
    assert p[1].end <= p[2].start and p[2].end <= p[3].start


def test_cycle_raises_naming_both_tasks():
    with pytest.raises(CycleError) as err:
        run([T(1, deps=(2,)), T(2, deps=(1,)), T(3)])
    assert sorted(err.value.ids) == [1, 2]


def test_cpm_slack_and_tightness():
    p = run([T(1, 4), T(2, 4, deadline=MON, deps=(1,))])
    assert p[2].ls + 4 == 8  # LF(B) = 8
    assert p[2].ls == 4
    assert p[1].ls + 4 == 4  # LF(A) = LS(B) = 4
    assert p[1].slack_hours == 0
    assert p[1].components["tightness"].value == 1


def test_long_task_is_split_across_days():
    blocks = run([T(1, 10)])[1].blocks
    assert [(b.start, b.end) for b in blocks] == [(at(0, 9), at(0, 17)), (at(1, 9), at(1, 11))]


def test_blocked_date_and_zero_hour_weekday_are_skipped():
    settings = SettingsIn(time(9), (8, 0, 8, 8, 8, 8, 8))
    blocks = run([T(1, 24)], settings=settings, blocked={MON + timedelta(days=2)})[1].blocks
    assert [b.date for b in blocks] == [MON, MON + timedelta(days=3), MON + timedelta(days=4)]


def test_plan_starts_at_now_rounded_up():
    first_block = run([T(1, 8)], now=at(0, 13, 7))[1].blocks[0]
    assert first_block.start == at(0, 13, 15)
    assert (first_block.end - first_block.start) == timedelta(hours=3.75)


def test_highest_score_first_and_tie_breaks():
    assert first([T(1, priority=1), T(2, priority=5)]) == 2
    assert first([T(1, deadline=MON + timedelta(days=30)), T(2, deadline=MON + timedelta(days=20))]) == 2
    assert first([T(1, 2), T(2, 1)]) == 2
    assert first([T(2), T(1)]) == 1


def test_low_priority_blocker_inherits_urgency():
    low, urgent, medium = T(1, priority=1), T(2, priority=5, deadline=MON, deps=(1,)), T(3, priority=3)
    p = run([low, urgent, medium])
    assert p[1].score > p[3].score
    assert p[1].start < p[3].start


def test_infeasible_deadline_is_at_risk_with_lateness():
    p = run([T(1, 10, deadline=MON, title="Big")])[1]
    assert p.at_risk and p.lateness_hours == 2.0
    assert p.explanation[2] == (
        "At risk: finishes 2.0 h after its deadline (Mon 2 Dec). "
        "Extend the deadline, shorten the task, or add hours before Mon"
    )


def test_overdue_deadline_is_urgent_and_at_risk():
    p = run([T(1, deadline=MON - timedelta(days=1))])[1]
    assert p.components["urgency"].value == 1
    assert p.at_risk


def test_done_tasks_are_ignored_and_satisfy_dependencies():
    p = run([T(1, done=True), T(2, deps=(1,))])
    assert list(p) == [2]
    assert p[2].start == at(0, 9)


def test_horizon_overflow_is_unscheduled_and_cursor_does_not_move():
    one_hour_mondays = SettingsIn(time(9), (1, 0, 0, 0, 0, 0, 0))
    p = run([T(1, 20, priority=5), T(2, 1, deps=(1,)), T(3, 1)], settings=one_hour_mondays)
    assert p[1].unscheduled and p[1].at_risk and p[1].blocks == []
    assert p[2].unscheduled  # its predecessor never finishes
    assert p[3].start == at(0, 9)
    assert p[1].explanation[2] == "Doesn't fit in the next 90 days of available hours"


def test_all_zero_weights_raise():
    with pytest.raises(WeightsError):
        run([T(1)], weights={"urgency": 0, "importance": 0, "slack": 0})


def test_same_input_gives_identical_output():
    tasks = [T(1, 3, deadline=MON + timedelta(days=2)), T(2, 5, deps=(1,), priority=4), T(3, 1)]
    assert plan(tasks, EIGHT, (), W, NOW) == plan(tasks, EIGHT, (), W, NOW)


def test_explanation_lines():
    p = run([T(1, 1, title="A", priority=5), T(2, 1, title="B", priority=4), T(3, 1, title="C", priority=1),
             T(4, 1, title="D", deps=(1,), priority=5, deadline=MON + timedelta(days=4))])
    assert p[1].explanation[0] == (
        "Starts Mon 2 Dec, 09:00 · Score 31.0 = urgency 0.0/50 + importance 30.0/30 + tightness 1.0/20"
    )
    assert p[4].score == 66.7  # urgency 35.7 (4 days) + importance 30 + tightness 1.0 (slack 38 h)
    assert p[1].explanation[1] == "Highest score among 3 ready tasks"
    assert p[4].explanation[1] == "Waited for 'A' to finish"
    assert p[3].explanation[1] == "Was ready earlier but ranked below 'A' (31.0) and 'D' (66.7)"
    assert p[1].explanation[2] == "No deadline"
    assert p[4].explanation[2] == "Deadline Fri 6 Dec, 38.0 h to spare"


def test_summary():
    result = plan([T(1, 10, deadline=MON), T(2, 2)], EIGHT, (), W, NOW)
    s = result.summary
    assert s["planned_hours"] == 12 and s["finish_date"] == MON + timedelta(days=1)
    assert s["available_hours"] == 16 and s["utilization"] == 0.75 and s["at_risk_count"] == 1


def test_500_tasks_with_1000_edges_plan_under_one_second():
    rng = random.Random(42)
    edges = set()
    while len(edges) < 1000:
        a, b = sorted(rng.sample(range(500), 2))
        edges.add((a, b))
    deps = {i: tuple(a for a, b in edges if b == i) for i in range(500)}
    tasks = [
        T(i, rng.randint(1, 32) / 4, priority=rng.randint(1, 5), deps=deps[i],
          deadline=MON + timedelta(days=rng.randint(-2, 60)) if rng.random() < 0.7 else None)
        for i in range(500)
    ]
    started = clock.perf_counter()
    result = plan(tasks, EIGHT, {MON + timedelta(days=3)}, W, NOW)
    assert clock.perf_counter() - started < 1.0
    assert len(result.tasks) == 500
