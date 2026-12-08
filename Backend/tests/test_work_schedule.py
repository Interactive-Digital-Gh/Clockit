import unittest
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock
from pydantic import ValidationError
from app.schemas import WorkSchedule, EmployeeUpdate, EmployeeCreate
from app.services.work_schedule import scheduled_mode, with_pattern
from app.routers.employees import update_employee, create_employee

REMOTE = ['remote'] * 5 + ['off', 'off']


class WorkScheduleTests(unittest.TestCase):
    def schedule(self, weeks=None):
        first = ['office', 'remote', 'office', 'remote', 'remote', 'off', 'off']
        return WorkSchedule(starts_on=date(2026, 11, 9), weeks=weeks or [first])

    def test_two_office_days_repeat_weekly(self):
        schedule = self.schedule().model_dump(mode='json')
        self.assertEqual(scheduled_mode(schedule, date(2026, 11, 9)), 'office')
        self.assertEqual(scheduled_mode(schedule, date(2026, 11, 10)), 'remote')
        self.assertEqual(scheduled_mode(schedule, date(2026, 11, 11)), 'office')
        self.assertEqual(scheduled_mode(schedule, date(2026, 11, 14)), 'off')
        self.assertEqual(scheduled_mode(schedule, date(2026, 11, 16)), 'office')

    def test_alternate_weeks_repeat_across_year(self):
        schedule = WorkSchedule(starts_on=date(2026, 12, 21), weeks=[['office'] * 5 + ['off'] * 2, REMOTE]).model_dump(mode='json')
        self.assertEqual(scheduled_mode(schedule, date(2026, 12, 28)), 'remote')
        self.assertEqual(scheduled_mode(schedule, date(2027, 1, 4)), 'office')
        self.assertIsNone(scheduled_mode(schedule, date(2026, 12, 20)))
        self.assertIsNone(scheduled_mode(None, date(2026, 12, 20)))

    def test_two_remote_two_office(self):
        schedule = WorkSchedule(starts_on=date(2026, 11, 9), weeks=[REMOTE, REMOTE, ['office'] * 7, ['office'] * 7]).model_dump(mode='json')
        for day, expected in [(9, 'remote'), (16, 'remote'), (23, 'office'), (30, 'office')]:
            self.assertEqual(scheduled_mode(schedule, date(2026, 11, day)), expected)
        self.assertEqual(scheduled_mode(schedule, date(2026, 12, 7)), 'remote')

    def test_staggered_home_weeks_across_year(self):
        start = date(2026, 12, 7)
        office = ["office"] * 5 + ["off"] * 2
        for length in (2, 3, 5, 13, 52):
            schedules = [
                WorkSchedule(starts_on=start, weeks=[REMOTE if i == slot else office for i in range(length)])
                .model_dump(mode="json")
                for slot in range(length)
            ]
            for week in range(2 * length):
                friday = start + timedelta(weeks=week, days=4)
                modes = [scheduled_mode(schedule, friday) for schedule in schedules]
                self.assertEqual(modes.count("remote"), 1)
                self.assertEqual(modes[week % length], "remote")
                self.assertEqual(scheduled_mode(schedules[0], friday + timedelta(days=1)), "off")

    def test_patterns_can_be_inserted_between_existing_start_dates(self):
        plan = {"starts_on": "2026-11-09", "weeks": [REMOTE]}
        for start, mode in [("2026-12-07", "office"), ("2026-11-23", "off_site")]:
            plan = with_pattern(plan, {"starts_on": start, "weeks": [[mode] * 7]})
        for day, mode in [(date(2026, 11, 16), "remote"), (date(2026, 11, 30), "off_site"),
                          (date(2026, 12, 7), "office")]:
            self.assertEqual(scheduled_mode(plan, day), mode)

    def test_monthly_resets_including_leap_day(self):
        schedule = WorkSchedule(pattern='monthly', starts_on=date(2028, 1, 1), weeks=[REMOTE, REMOTE, ['office'] * 7, ['office'] * 7, ['office'] * 7]).model_dump(mode='json')
        self.assertEqual(scheduled_mode(schedule, date(2028, 2, 14)), 'remote')
        self.assertEqual(scheduled_mode(schedule, date(2028, 2, 15)), 'office')
        self.assertEqual(scheduled_mode(schedule, date(2028, 2, 29)), 'office')
        self.assertEqual(scheduled_mode(schedule, date(2028, 3, 1)), 'remote')
        self.assertIsNone(scheduled_mode(schedule, date(2027, 12, 31)))
        with self.assertRaises(ValidationError):
            WorkSchedule(pattern='monthly', starts_on=date(2028, 1, 1), weeks=[REMOTE] * 4)
        with self.assertRaises(ValidationError):
            WorkSchedule(pattern='monthly', starts_on=date(2028, 1, 2), weeks=[REMOTE] * 5)

    def test_reject_invalid_patterns(self):
        for weeks in [[], [REMOTE] * 53, [['office']], [['unknown'] * 7]]:
            with self.assertRaises(ValidationError):
                self.schedule(weeks=weeks if weeks else [[]])
        with self.assertRaises(ValidationError):
            WorkSchedule(starts_on=date(2026, 11, 10), weeks=[REMOTE])

    def test_update_serializes_dates_and_clear_is_explicit(self):
        db = MagicMock()
        employee = SimpleNamespace(work_schedule=None, name='Employee')
        db.get.return_value = employee
        update_employee('id', EmployeeUpdate(work_schedule=self.schedule()), db, None)
        self.assertEqual(employee.work_schedule['starts_on'], '2026-11-09')
        saved = employee.work_schedule
        update_employee('id', EmployeeUpdate(name='Changed'), db, None)
        self.assertEqual(employee.work_schedule, saved)
        update_employee('id', EmployeeUpdate(work_schedule=None), db, None)
        self.assertIsNone(employee.work_schedule)

    def test_create_serializes_schedule(self):
        db = MagicMock()
        employee = create_employee(EmployeeCreate(name='Employee', work_schedule=self.schedule()), db, None)
        self.assertEqual(employee.work_schedule['starts_on'], '2026-11-09')
        db.commit.assert_called_once()


if __name__ == '__main__':
    unittest.main()
