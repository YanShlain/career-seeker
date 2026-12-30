import pytest

from backend.infrastructure.linkedin_mcp.gateway import _job_from_raw, _parse_job_posting_section

SAMPLE_POSTING = """Dropit

Principal Data Scientist – Retail Optimization

Tel Aviv District, Israel · 2 days ago · 18 people clicked apply

Promoted by hirer · Responses managed off LinkedIn

Hybrid
Full-time
Apply
Save
About the job

About Us

For over a decade, we have been quietly mastering retail data.
"""


def test_parse_job_posting_section():
    parsed = _parse_job_posting_section(SAMPLE_POSTING)
    assert parsed["company"] == "Dropit"
    assert "Principal Data Scientist" in parsed["title"]
    assert parsed["location"] == "Tel Aviv District, Israel"
    assert parsed["published"] == "2 days ago"
    assert parsed["applicant_count"] == "18 people clicked apply"
    assert "Hybrid" in parsed["work_type"]
    assert "About Us" in parsed["description"]


def test_job_from_raw_sections():
    job = _job_from_raw(
        "4413670730",
        {"sections": {"job_posting": SAMPLE_POSTING}},
    )
    assert job.company == "Dropit"
    assert "Principal Data Scientist" in job.position
    assert job.location == "Tel Aviv District, Israel"
    assert job.published == "2 days ago"


def _applied(posting: str, **raw) -> bool | None:
    return _job_from_raw("1", {"sections": {"job_posting": posting}, **raw}).already_applied


@pytest.mark.parametrize("line", ["Applied", "Applied 2 days ago", "Applied on Dec 3, 2026"])
def test_applied_status_read_from_page_text(line):
    assert _applied(SAMPLE_POSTING.replace("Apply\n", f"{line}\n")) is True


def test_not_applied_is_unknown():
    assert _applied(SAMPLE_POSTING) is None


def test_applied_in_company_title_or_description_is_not_a_status():
    posting = SAMPLE_POSTING.replace("Dropit", "Applied").replace(
        "Principal Data Scientist", "Applied Scientist"
    )
    assert _applied(posting + "\nApplied 3 methods\n") is None


def test_structured_applied_status_wins_over_page_text():
    posting = SAMPLE_POSTING.replace("Apply\n", "Applied 2 days ago\n")
    assert _applied(posting, already_applied=False) is False
