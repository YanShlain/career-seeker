"""How the MCP server's paging report becomes `has_more` and a warning, and the time limits."""

import re
from pathlib import Path

import pytest

from backend.infrastructure.linkedin_mcp.client import DEFAULT_TIMEOUT_SECONDS
from tests.unit.test_search_location_keywords import FakeSearchServer

ROOT = Path(__file__).parents[2]


@pytest.mark.parametrize(
    "reason,has_more",
    [("max_pages", True), ("time_budget", True), ("complete", False), ("no_new_ids", False)],
)
async def test_stop_reason_says_whether_there_are_more_pages(reason, has_more):
    pagination = {"pages_fetched": 3, "next_offset": 75, "reason": reason}
    server = FakeSearchServer({"job_ids": ["1"], "pagination": pagination})
    hits = await server.gateway().search_jobs({"keywords": "go", "max_pages": 5})
    assert hits.has_more is has_more


@pytest.mark.parametrize("extra", [{}, {"pagination": None}, {"pagination": {"reason": "new"}}])
async def test_missing_or_unknown_reason_is_unknown(extra):
    hits = await FakeSearchServer({"job_ids": ["1"], **extra}).gateway().search_jobs({"keywords": "go"})
    assert hits.has_more is None
    assert hits.warnings == []


async def test_running_out_of_time_warns_with_the_pages_read():
    pagination = {"pages_fetched": 9, "next_offset": 225, "reason": "time_budget"}
    server = FakeSearchServer({"job_ids": ["1"], "pagination": pagination})
    hits = await server.gateway().search_jobs({"keywords": "go", "max_pages": 10})
    assert len(hits.warnings) == 1
    assert "only 9 of 10 pages" in hits.warnings[0]


def test_client_waits_longer_than_the_mcp_server_works():
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    match = re.search(r'"--tool-timeout", "(\d+)"', compose)
    assert match and DEFAULT_TIMEOUT_SECONDS > int(match.group(1))
