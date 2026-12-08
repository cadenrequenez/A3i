from collections import defaultdict
from dataclasses import replace
from datetime import date, timedelta
from typing import Iterable

from app.models import MD, Schedule
from app.models.schedule import ScheduleTimeOff
from app.scheduling.rules import (
    ED_DAN_WEEKEND_CAP_NAMES,
    NormalizedDayAssignment,
    ScheduleRuleset,
    ScheduleViolation,
    validate_schedule,
)


# A weekend with a Sunday in the month may need the prior week's Friday.
NEIGHBOR_DAYS = timedelta(days=9)
WEEKEND_LENGTH = timedelta(days=2)
WEEK = timedelta(days=7)


def _name_key(name: str) -> str:
    return " ".join(name.split()).casefold()


def _roster_id(value: object) -> int | None:
    if type(value) is int and value > 0:
        return value
    if isinstance(value, str) and value.isascii() and value.isdecimal() and len(value) <= 10:
        return int(value) or None
    return None


def _weekend_pair(
    calls: dict[date, NormalizedDayAssignment], friday: date,
) -> set[int] | None:
    block = [calls.get(friday + timedelta(days=offset)) for offset in range(3)]
    if any(not day or None in (day.first_call_md_id, day.second_call_md_id) for day in block):
        return None
    first = calls[friday]
    return {md_id for md_id in (first.first_call_md_id, first.second_call_md_id) if md_id is not None}


def _review_date(
    violation: ScheduleViolation,
    calls: dict[date, NormalizedDayAssignment],
    month_start: date,
    month_end: date,
) -> ScheduleViolation | None:
    day = violation.date
    if day is None:
        return None
    if violation.code == "BACK_TO_BACK_WEEKEND" and not _weekend_pair(calls, day - WEEK):
        # The shared validator also compares complete weekends separated by a gap.
        return None
    if month_start <= day <= month_end:
        return violation

    if violation.code in {"WEEKEND_CONTINUITY", "WEEKEND_PATTERN"} and day < month_start <= day + WEEKEND_LENGTH:
        anchor = month_start
    elif violation.code == "BACK_TO_BACK_WEEKEND":
        if day < month_start <= day + WEEKEND_LENGTH:
            anchor = month_start
        elif day > month_end and day - WEEK <= month_end:
            anchor = max(month_start, day - WEEK)
        else:
            return None
    elif violation.code == "THURSDAY_MAPPING" and day > month_end and day - timedelta(days=6) <= month_end:
        anchor = max(month_start, day - timedelta(days=6))
    elif violation.code in {"BACK_TO_BACK_DAILY_CALL", "EVERY_OTHER_NIGHT_FIRST_CALL"} and day > month_end:
        earlier = day - timedelta(days=1 if violation.code == "BACK_TO_BACK_DAILY_CALL" else 2)
        if earlier > month_end:
            return None
        anchor = earlier
    else:
        return None

    return replace(violation, date=anchor, message=f"{violation.message} ({day.isoformat()})")


def review_rio_calls(
    schedules: Iterable[Schedule],
    roster: Iterable[MD],
    time_off: Iterable[ScheduleTimeOff],
    *,
    month_start: date,
    month_end: date,
    ruleset: ScheduleRuleset,
) -> list[ScheduleViolation]:
    doctors = {md.id: md for md in roster}
    names = {}
    availability = {}
    for md_id, md in doctors.items():
        metadata = md.availability if isinstance(md.availability, dict) else {}
        scheduling_name = metadata.get("scheduling_name")
        names[md_id] = scheduling_name if isinstance(scheduling_name, str) and scheduling_name.strip() else md.name
        if md.active and isinstance(metadata.get("vacations"), list):
            availability[md_id] = metadata
    cv_qualified = {md_id for md_id, md in doctors.items() if md.active and md.cv_qualified}
    rows_by_date = defaultdict(list)
    for row in schedules:
        rows_by_date[row.date].append(row)

    time_off_by_md = defaultdict(list)
    for entry in time_off:
        time_off_by_md[entry.md_id].append(entry)

    calls: dict[date, NormalizedDayAssignment] = {}
    guest_ids: dict[str, int] = {}
    violations: list[ScheduleViolation] = []
    for day, rows in sorted(rows_by_date.items()):
        in_month = month_start <= day <= month_end
        if len(rows) > 1:
            if in_month:
                violations.append(ScheduleViolation(
                    "DUPLICATE_SCHEDULE_DAY", "Multiple saved schedules exist for this day. Review which record is correct.",
                    day, [], "error",
                ))
            continue

        call_data = rows[0].call_assignments
        if not isinstance(call_data, dict):
            call_data = {}
        pair: list[int | None] = []
        for position in ("first", "second"):
            md_id = _roster_id(call_data.get(f"{position}_call_md_id", call_data.get(f"{position}_call")))
            guest = call_data.get(f"{position}_call_guest_name")
            if md_id is None and isinstance(guest, str) and guest.strip():
                key = _name_key(guest)
                md_id = guest_ids.setdefault(key, -1 - len(guest_ids))
                names.setdefault(md_id, guest.strip())
            pair.append(md_id)
        first, second = pair
        calls[day] = NormalizedDayAssignment(day, first, second)
        if not in_month:
            continue

        assigned = {md_id for md_id in pair if md_id is not None}
        guests = sorted(names[md_id] for md_id in assigned if md_id < 0)
        if guests:
            violations.append(ScheduleViolation(
                "GUEST_PRIVILEGES_UNVERIFIED", "Verify guest privileges and qualifications separately.", day, guests, "warning",
            ))
        for md_id in sorted(assigned):
            if md_id < 0:
                continue
            doctor = doctors.get(md_id)
            name = names.get(md_id, f"Roster ID {md_id}")
            if doctor is None:
                violations.append(ScheduleViolation(
                    "ROSTER_DOCTOR_NOT_FOUND", "A saved call references a doctor no longer in the roster.", day, [name], "error",
                ))
            elif not doctor.active:
                violations.append(ScheduleViolation(
                    "INACTIVE_CALL_ASSIGNMENT", "An inactive doctor is assigned to call.", day, [name], "error",
                ))
            if any(entry.start_date <= day <= entry.end_date for entry in time_off_by_md.get(md_id, [])):
                violations.append(ScheduleViolation(
                    "TIME_OFF_CONFLICT", "A doctor is assigned to call during saved time off.", day, [name], "error",
                ))

        if first is None or second is None:
            continue
        if first != second and names.get(first) and names.get(second) and _name_key(names[first]) == _name_key(names[second]):
            violations.append(ScheduleViolation(
                "DUPLICATE_CALL_ASSIGNMENT", "Check whether the first and second call names refer to the same doctor.",
                day, [names[first]], "warning",
            ))
        if ruleset.require_cv_coverage and not guests and not (assigned & cv_qualified):
            violations.append(ScheduleViolation(
                "MISSING_CV_COVERAGE", "At least one on-call MD must be CV-qualified.",
                day, [names.get(md_id, f"Roster ID {md_id}") for md_id in (first, second)], "error",
            ))

    engine_violations = validate_schedule(
        calls.values(),
        ruleset=replace(ruleset, require_cv_coverage=False),
        expected_start_date=month_start,
        expected_end_date=month_end,
        md_name_lookup=names,
        md_availability_lookup=availability,
    )
    for item in engine_violations:
        if item.code == "MISSING_DAY" and item.date in rows_by_date:
            # Ambiguous saved days are reported explicitly and excluded from rule comparisons.
            continue
        visible = _review_date(item, calls, month_start, month_end)
        if visible:
            violations.append(visible)

    # As in generation, a weekend counts toward the month containing its Friday.
    if ruleset.require_weekend_continuity:
        weekend_counts: dict[int, int] = defaultdict(int)
        for friday in calls:
            if friday.weekday() != 4 or not month_start <= friday <= month_end:
                continue
            for md_id in sorted(_weekend_pair(calls, friday) or ()):
                if md_id > 0 and _name_key(names.get(md_id, "")) in ED_DAN_WEEKEND_CAP_NAMES:
                    weekend_counts[md_id] += 1
                    if weekend_counts[md_id] > 1:
                        violations.append(ScheduleViolation(
                            "WEEKEND_CAP_ED_DAN", "Ed and Dan can only be on one weekend per month.",
                            friday, [names[md_id]], "error",
                        ))

    distinct = {(item.date, item.code, tuple(item.people), item.message): item for item in violations}
    return sorted(distinct.values(), key=lambda item: (item.date, item.severity, item.code, item.people, item.message))
