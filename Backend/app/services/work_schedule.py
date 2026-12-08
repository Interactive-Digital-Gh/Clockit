"""Resolve effective-dated patterns in the employee's schedule JSON."""
from datetime import date


def pattern_on(schedule: dict | None, day: date) -> dict | None:
    if not schedule:
        return None
    key = day.isoformat()
    if schedule["starts_on"] <= key:
        return schedule
    return max(
        (p for p in schedule.get("previous", []) if p["starts_on"] <= key),
        key=lambda p: p["starts_on"], default=None,
    )


def with_pattern(schedule: dict | None, pattern: dict) -> dict:
    periods = {p["starts_on"]: p for p in (schedule or {}).get("previous", [])}
    if schedule:
        periods[schedule["starts_on"]] = {k: v for k, v in schedule.items() if k != "previous"}
    periods[pattern["starts_on"]] = pattern
    ordered = sorted(periods.values(), key=lambda p: p["starts_on"])
    return {**ordered[-1], "previous": ordered[:-1]}


def scheduled_mode(schedule: dict | None, day: date) -> str | None:
    pattern = pattern_on(schedule, day)
    if pattern is None:
        return None
    weeks = pattern["weeks"]
    if pattern.get("pattern") == "monthly":
        week = (day.day - 1) // 7
    else:
        start = date.fromisoformat(pattern["starts_on"])
        week = ((day - start).days // 7) % len(weeks)
    return weeks[week][day.weekday()]
