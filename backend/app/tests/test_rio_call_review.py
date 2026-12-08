from datetime import date, timedelta

import pytest

from app import models
from app.models.schedule import ScheduleTimeOff
from app.tests.utils import create_user, get_auth_headers


URL = "/api/v1/schedules/call-review"


@pytest.fixture
def review_data(db_session, client):
    owner = create_user(db_session, "review-owner", "test-secret", "admin")
    other = create_user(db_session, "review-other", "test-secret", "read-only")
    rio = models.Facility(site_name="Rio Grande Regional Hospital")
    driscoll = models.Facility(site_name="Driscoll")
    first = models.MD(name="Edward Requenez", cv_qualified=True)
    second = models.MD(name="Second Doctor")
    third = models.MD(name="Third Doctor")
    inactive = models.MD(name="Retired Doctor", active=False, cv_qualified=True)
    db_session.add_all([rio, driscoll, first, second, third, inactive])
    db_session.commit()
    headers = get_auth_headers(client, owner.username, "test-secret")
    return owner, other, rio, driscoll, first, second, third, inactive, headers


def save_pair(db, account, site, day, first, second, **extras):
    row = models.Schedule(
        owner_id=account.id,
        facility_id=site.id,
        date=day,
        call_assignments={"first_call_md_id": first, "second_call_md_id": second, **extras},
    )
    db.add(row)


def save_weekend(db, account, site, friday, first, second):
    for offset, (a, b) in enumerate([(first, second), (second, first), (first, second)]):
        save_pair(db, account, site, friday + timedelta(days=offset), a, b)


def fetch_review(client, headers, facility, year, month):
    result = client.get(URL, params={"facility_id": facility.id, "year": year, "month": month}, headers=headers)
    assert result.status_code == 200, result.text
    assert result.headers["cache-control"] == "private, no-store"
    payload = result.json()
    assert payload["ok"] == (not payload["violations"])
    assert all(item["date"].startswith(f"{year:04d}-{month:02d}-") for item in payload["violations"])
    return payload["violations"]


def test_review_requires_login_and_scopes_rows_and_time_off_by_owner(client, db_session, review_data):
    owner, other, rio, driscoll, first, second, third, _, headers = review_data
    day = date(2026, 11, 3)
    save_pair(db_session, owner, rio, day, first.id, second.id)
    save_pair(db_session, other, rio, day, third.id, third.id)
    for account, site in [(other, rio), (owner, driscoll)]:
        db_session.add(ScheduleTimeOff(
            owner_id=account.id, facility_id=site.id, md_id=first.id, start_date=day, end_date=day,
        ))
    db_session.commit()

    params = {"year": 2026, "month": 11, "facility_id": rio.id}
    assert client.get(URL, params=params).status_code == 401
    assert client.get(URL, params={**params, "month": 13}, headers=headers).status_code == 422
    for other_facility in (driscoll.id, 99999):
        assert client.get(URL, params={**params, "facility_id": other_facility}, headers=headers).status_code == 400
    issues = fetch_review(client, headers, rio, 2026, 11)
    assert len(issues) == 29
    assert all(item["code"] == "MISSING_DAY" for item in issues)
    assert db_session.query(models.Schedule).count() == 2

    other_headers = get_auth_headers(client, other.username, "test-secret")
    other_issues = fetch_review(client, other_headers, rio, 2026, 11)
    assert any(item["code"] == "DUPLICATE_CALL_ASSIGNMENT" and item["people"] == [third.name] for item in other_issues)
    assert all(first.name not in item["people"] for item in other_issues)


def test_review_distinguishes_guest_privileges_partial_calls_cv_and_saved_off(client, db_session, review_data):
    owner, _, rio, _, first, second, third, inactive, headers = review_data
    first.cv_qualified = False
    save_pair(db_session, owner, rio, date(2026, 11, 2), None, second.id, first_call_guest_name="Visiting Doctor")
    save_pair(db_session, owner, rio, date(2026, 11, 4), third.id, None)
    save_pair(db_session, owner, rio, date(2026, 11, 6), second.id, inactive.id)
    save_pair(db_session, owner, rio, date(2026, 11, 9), 999999, first.id)
    db_session.add(ScheduleTimeOff(
        owner_id=owner.id, facility_id=rio.id, md_id=third.id,
        start_date=date(2026, 10, 30), end_date=date(2026, 11, 5),
    ))
    db_session.commit()
    issues = fetch_review(client, headers, rio, 2026, 11)
    issues_for = {
        day: {item["code"]: item for item in issues if item["date"] == f"2026-11-{day}"}
        for day in ("02", "04", "06", "09")
    }
    assert set(issues_for["02"]) == {"GUEST_PRIVILEGES_UNVERIFIED"}
    assert issues_for["02"]["GUEST_PRIVILEGES_UNVERIFIED"]["severity"] == "warning"
    assert issues_for["02"]["GUEST_PRIVILEGES_UNVERIFIED"]["people"] == ["Visiting Doctor"]
    assert set(issues_for["04"]) == {"MISSING_CALL_SLOT", "TIME_OFF_CONFLICT"}
    assert issues_for["04"]["TIME_OFF_CONFLICT"]["people"] == [third.name]
    assert set(issues_for["06"]) == {"MISSING_CV_COVERAGE", "INACTIVE_CALL_ASSIGNMENT"}
    assert issues_for["06"]["INACTIVE_CALL_ASSIGNMENT"]["people"] == [inactive.name]
    assert "ROSTER_DOCTOR_NOT_FOUND" in issues_for["09"]


def test_review_uses_prior_and_following_month_when_rules_cross_boundaries(client, db_session, review_data):
    owner, _, rio, _, first, second, third, _, headers = review_data
    a, b, c = first.id, second.id, third.id
    save_weekend(db_session, owner, rio, date(2026, 10, 23), a, b)
    save_weekend(db_session, owner, rio, date(2026, 10, 30), a, c)
    save_pair(db_session, owner, rio, date(2026, 11, 5), a, b)
    save_weekend(db_session, owner, rio, date(2026, 11, 27), a, b)
    save_pair(db_session, owner, rio, date(2026, 11, 30), a, b)
    save_pair(db_session, owner, rio, date(2026, 12, 1), a, b)
    save_pair(db_session, owner, rio, date(2026, 12, 2), a, b)
    save_pair(db_session, owner, rio, date(2026, 12, 3), a, c)
    db_session.commit()

    issues = fetch_review(client, headers, rio, 2026, 11)
    dated_codes = {(item["code"], item["date"]) for item in issues}
    assert ("BACK_TO_BACK_WEEKEND", "2026-11-01") in dated_codes
    assert ("THURSDAY_MAPPING", "2026-11-05") in dated_codes
    assert ("THURSDAY_MAPPING", "2026-11-27") in dated_codes
    assert ("BACK_TO_BACK_DAILY_CALL", "2026-11-30") in dated_codes
    assert ("EVERY_OTHER_NIGHT_FIRST_CALL", "2026-11-30") in dated_codes
    assert ("BACK_TO_BACK_WEEKEND", "2026-11-27") not in dated_codes
    assert all(code != "WEEKEND_CAP_ED_DAN" for code, _ in dated_codes)


def test_review_checks_split_weekend_and_dates_the_monthly_cap(client, db_session, review_data):
    owner, _, rio, _, first, second, third, _, headers = review_data
    a, b, c = first.id, second.id, third.id
    friday = date(2026, 10, 30)
    save_pair(db_session, owner, rio, friday, a, b)
    save_pair(db_session, owner, rio, date(2026, 10, 31), b, a)
    save_pair(db_session, owner, rio, date(2026, 11, 1), a, c)
    save_weekend(db_session, owner, rio, date(2026, 11, 13), a, b)
    save_weekend(db_session, owner, rio, date(2026, 11, 27), a, c)
    db_session.commit()

    issues = fetch_review(client, headers, rio, 2026, 11)
    weekend_issues = [item for item in issues if "WEEKEND_" in item["code"]]
    assert [(item["code"], item["date"]) for item in weekend_issues] == [
        ("WEEKEND_CONTINUITY", "2026-11-01"), ("WEEKEND_CAP_ED_DAN", "2026-11-27"),
    ]
    assert weekend_issues[-1]["people"] == [first.name]


def test_review_handles_leap_day_vacation_and_duplicate_saved_days(client, db_session, review_data):
    owner, _, rio, _, first, second, third, _, headers = review_data
    second.availability = {"vacations": [{"start": "2028-02-29", "end": "2028-03-02"}]}
    save_pair(db_session, owner, rio, date(2028, 2, 27), first.id, third.id)
    save_pair(db_session, owner, rio, date(2028, 2, 28), first.id, third.id)
    save_pair(db_session, owner, rio, date(2028, 2, 28), first.id, second.id)
    save_pair(db_session, owner, rio, date(2028, 2, 29), first.id, second.id)
    db_session.commit()

    issues = fetch_review(client, headers, rio, 2028, 2)
    dated_codes = {(item["code"], item["date"]) for item in issues}
    assert sum(item["code"] == "MISSING_DAY" for item in issues) == 26
    assert ("VACATION_PRECALL", "2028-02-27") in dated_codes
    assert ("DUPLICATE_SCHEDULE_DAY", "2028-02-28") in dated_codes
    assert ("MISSING_DAY", "2028-02-28") not in dated_codes
    assert ("VACATION_CONFLICT", "2028-02-29") in dated_codes
