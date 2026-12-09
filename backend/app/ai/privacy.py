"""Personal-data guard for anything sent to an external model provider (DPDP Act, 2023)."""

import re

from app.core.config import get_settings
from app.core.errors import ApiError

_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# Indian and international phone numbers: 10+ digits with optional +, spaces, dashes or brackets.
_PHONE = re.compile(r"(?<!\w)(?:\+?\d[\d\s().-]{8,}\d)(?!\w)")


def redact_contact_details(text: str) -> str:
    """Masks email addresses and phone numbers. Used on all document text before it is chunked or sent."""
    text = _EMAIL.sub("[email]", text)
    return _PHONE.sub(lambda m: "[phone]" if sum(c.isdigit() for c in m.group()) >= 10 else m.group(), text)


class PersonalDataBlocked(ApiError):
    def __init__(self) -> None:
        super().__init__(
            "FORBIDDEN",
            "This request includes personal data, and sending personal data to an external AI provider is turned off.",
            {"reason": "personal_data_policy"},
        )


def personal_data_allowed_externally() -> bool:
    return get_settings().ai_allow_personal_data_to_providers
