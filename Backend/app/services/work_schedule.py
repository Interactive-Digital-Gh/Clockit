"""Resolve effective-dated patterns in the employee's schedule JSON."""
from datetime import date, datetime, time, timedelta, timezone

from fastapi import HTTPException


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


def is_security_placement(employee) -> bool:
    return bool(employee.temporary_access_ends_on and employee.employment_type == "Security Officer")


def pattern_for_employee(employee, pattern) -> dict:
    values = pattern.model_dump(mode="json", exclude={"previous", "shift_hours"})
    active = pattern_on(employee.work_schedule, pattern.starts_on)
    if "shift_hours" in pattern.model_fields_set:
        hours = pattern.shift_hours.model_dump() if pattern.shift_hours else None
    else:
        hours = active.get("shift_hours") if active else None
    if hours is not None:
        if not getattr(employee, "temporary_access_ends_on", None):
            raise HTTPException(422, "Custom shift hours are available for temporary staff.")
        start, end = shift_window(pattern.starts_on, hours)
        if is_security_placement(employee) and end - start != timedelta(hours=12):
            raise HTTPException(422, "Security Officer shifts must be 12 hours long.")
        values["shift_hours"] = hours
    return values


def shift_window(day: date, hours: dict) -> tuple[datetime, datetime]:
    start = datetime.combine(day, time.fromisoformat(hours["start"]), tzinfo=timezone.utc)
    end = datetime.combine(day, time.fromisoformat(hours["end"]), tzinfo=timezone.utc)
    return start, end if end > start else end + timedelta(days=1)


def employee_shift(employee, day: date) -> tuple[datetime, datetime] | None:
    if not employee.temporary_access_ends_on or day > employee.temporary_access_ends_on:
        return None
    if employee.date_join and day < employee.date_join:
        return None
    pattern = pattern_on(employee.work_schedule, day)
    if not pattern or not pattern.get("shift_hours") or employee.work_mode_on(day) in {None, "off"}:
        return None
    return shift_window(day, pattern["shift_hours"])
