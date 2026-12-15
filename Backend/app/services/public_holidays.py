"""Observed Ghana public holidays used by all ClockIt agencies."""
from datetime import date
from types import MappingProxyType


# The Ministry of the Interior publishes the national observance dates:
# https://mint.gov.gh/public/index.php/public-holidays
# The Ghana Embassy to the Holy See lists the 2027 dates and flags days that
# can be moved by declaration:
# https://www.ghanaembassyholysee.it/en/consular-services/public-holidays
# Add potentially substituted and movable days after their observance is announced.
GHANA_PUBLIC_HOLIDAYS = MappingProxyType({
    date(2026, 12, 25): "Christmas Day",
    date(2026, 12, 28): "Boxing Day (observed)",
    date(2027, 1, 1): "New Year's Day",
    date(2027, 3, 26): "Good Friday",
    date(2027, 3, 29): "Easter Monday",
    date(2027, 12, 3): "Farmers' Day",
})
