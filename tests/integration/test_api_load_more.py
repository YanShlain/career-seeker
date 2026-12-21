"""POST /search/?load_more=true and the `has_more` flag of the streamed `start` event."""

import json

import pytest

from backend.domain.gateways import SearchHits
from backend.infrastructure.linkedin_mcp.gateway import MockLinkedInGateway

SEARCH = "/api/v1/search/"
STREAM = {"Accept": "application/x-ndjson"}


@pytest.mark.parametrize("has_more", [True, False])
def test_start_event_says_whether_there_are_more_pages(client, monkeypatch, has_more):
    async def search_jobs(self, filters):
        return SearchHits(["1001"], has_more=has_more)

    monkeypatch.setattr(MockLinkedInGateway, "search_jobs", search_jobs)
    resp = client.post(SEARCH, json={"keywords": "engineer"}, headers=STREAM)
    assert json.loads(resp.text.splitlines()[0]) == {"type": "start", "total": 1, "has_more": has_more}


def test_load_more_is_not_saved_as_the_last_search(client):
    body = {"keywords": "engineer", "max_pages": 3}
    assert client.post(SEARCH, json=body, headers=STREAM).status_code == 200
    more = client.post(f"{SEARCH}?load_more=true", json={**body, "max_pages": 5}, headers=STREAM)
    assert more.status_code == 200
    assert client.get("/api/v1/search/last").json()["max_pages"] == 3


def test_load_more_fetches_only_new_jobs(client, monkeypatch):
    fetched: list[str] = []
    original = MockLinkedInGateway.get_job_details

    async def counted(self, job_id):
        fetched.append(job_id)
        return await original(self, job_id)

    monkeypatch.setattr(MockLinkedInGateway, "get_job_details", counted)
    client.post(SEARCH, json={"keywords": "engineer"}, headers=STREAM)
    fetched.clear()
    # 1003 has no insights block, so a plain search would fetch it again.
    resp = client.post(f"{SEARCH}?load_more=true", json={"keywords": "engineer"}, headers=STREAM)
    assert fetched == []
    assert json.loads(resp.text.splitlines()[-1]) == {"type": "done", "total": 5}


def test_load_more_validates_filters(client):
    resp = client.post(f"{SEARCH}?load_more=true", json={"keywords": "x", "max_pages": 11}, headers=STREAM)
    assert resp.status_code == 422
