from enum import StrEnum


class ProgressStage(StrEnum):
    VIEWED = "viewed"  # the posting was opened on LinkedIn
    APPLIED = "applied"
    SCREENING = "screening"
    INTERVIEW = "interview"
    OFFER = "offer"
    HIRED = "hired"
    WITHDRAWN = "withdrawn"
    REJECTED = "rejected"
    CLOSED = "closed"  # the position is no longer open (filled or cancelled)
    NO_RESPONSE = "no_response"  # the company stopped answering


class InterviewType(StrEnum):
    PHONE = "phone"
    VIDEO = "video"
    ONSITE = "onsite"
    TECHNICAL = "technical"
    BEHAVIORAL = "behavioral"
    OTHER = "other"
