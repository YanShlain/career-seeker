"""JsonJobStore reads and rewrites the whole jobs file as rarely as it can.

The file holds every stored job (several MB), and "Load more" passes over all the earlier
jobs again. Rewriting it for each one froze the backend for over a minute.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from backend.config import settings
from backend.domain.entities import Job, PipelineJob, ProfileSnapshot
from backend.domain.enums import ProgressStage
from backend.infrastructure.json import job_store
from backend.infrastructure.json.job_store import JsonJobStore
from backend.infrastructure.sqlite.store import DB_FILE, SqliteStore
from backend.services.pipeline_service import PipelineService
from backend.services.search_service import SearchRun, SearchService


@pytest.fixture
def io(monkeypatch: pytest.MonkeyPatch) -> dict[str, int]:
    """Counts whole-file reads and writes."""
    counts = {"read": 0, "write": 0}
    real_read, real_write = job_store.read_json, job_store.write_json_atomic

    def read(path: Path, default: Any) -> Any:
        counts["read"] += 1
        return real_read(path, default)

    def write(path: Path, data: Any) -> None:
        counts["write"] += 1
        real_write(path, data)

    monkeypatch.setattr(job_store, "read_json", read)
    monkeypatch.setattr(job_store, "write_json_atomic", write)
    return counts


async def test_unchanged_job_is_not_written(tmp_path: Path, io: dict[str, int]) -> None:
    store = JsonJobStore(tmp_path)
    await store.upsert_pipeline(PipelineJob(job_id="a", position="A"))
    await store.upsert_pipeline(PipelineJob(job_id="a", position="A"))
    assert io["write"] == 1


async def test_changed_job_is_written(tmp_path: Path) -> None:
    store = JsonJobStore(tmp_path)
    await store.upsert_pipeline(PipelineJob(job_id="a", position="A"))
    await store.upsert_pipeline(PipelineJob(job_id="a", position="B"))
    on_disk = await JsonJobStore(tmp_path).get_by_job_id("a")
    assert on_disk is not None and on_disk.position == "B"


async def test_file_is_parsed_once_while_it_does_not_change(tmp_path: Path, io: dict[str, int]) -> None:
    await JsonJobStore(tmp_path).upsert_pipeline(PipelineJob(job_id="a", position="A"))
    store = JsonJobStore(tmp_path)
    io["read"] = 0
    for _ in range(5):
        assert await store.get_by_job_id("a") is not None
    assert io["read"] == 1


async def test_edit_from_outside_is_seen_and_kept(tmp_path: Path) -> None:
    store = JsonJobStore(tmp_path)
    await store.upsert_pipeline(PipelineJob(job_id="a", position="A"))
    path = tmp_path / "pipeline_jobs.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["b"] = PipelineJob(job_id="b", position="Added by a script").model_dump(mode="json")
    path.write_text(json.dumps(data), encoding="utf-8")

    assert await store.get_by_job_id("b") is not None
    await store.upsert_pipeline(PipelineJob(job_id="c", position="C"))
    assert set(json.loads(path.read_text(encoding="utf-8"))) == {"a", "b", "c"}


async def test_failed_write_is_not_reported_as_stored(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = JsonJobStore(tmp_path)
    await store.upsert_pipeline(PipelineJob(job_id="a", position="A"))

    def disk_full(path: Path, data: Any) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(job_store, "write_json_atomic", disk_full)
    with pytest.raises(OSError):
        await store.upsert_pipeline(PipelineJob(job_id="a", position="B"))
    stored = await store.get_by_job_id("a")
    assert stored is not None and stored.position == "A"


async def test_changing_a_returned_job_does_not_change_the_store(tmp_path: Path) -> None:
    store = JsonJobStore(tmp_path)
    await store.upsert_pipeline(PipelineJob(job_id="a", position="A"))
    job = await store.get_by_job_id("a")
    assert job is not None
    job.progress_stage = ProgressStage.APPLIED
    again = await store.get_by_job_id("a")
    assert again is not None and again.progress_stage is None


class _Scorer:
    async def score(self, profile: ProfileSnapshot, job: Job) -> float:
        return 1.0


class _Gateway:
    """Every job is stored already, so nothing may be fetched."""

    async def get_job_details(self, job_id: str) -> Job:
        raise AssertionError(f"{job_id} was fetched")


async def test_load_more_over_stored_jobs_writes_once_per_chunk(
    tmp_path: Path, io: dict[str, int]
) -> None:
    store = JsonJobStore(tmp_path)
    ids = [str(i) for i in range(20)]
    for i in ids:
        await store.upsert_pipeline(
            PipelineJob(job_id=i, position=f"P{i}", description="text", match_score=1.0)
        )
    sqlite = SqliteStore(settings.data_dir / DB_FILE)
    svc = SearchService(store, sqlite, _Gateway(), _Scorer(), PipelineService(store, sqlite))
    run = SearchRun("run", ProfileSnapshot(), ids, None, None, None, reuse_stored=True)
    io["read"] = io["write"] = 0

    chunks = [c async for c in svc.iter_chunks(run, chunk_size=5)]

    assert sum(len(c.jobs) for c in chunks) == 20
    assert io["write"] <= len(chunks) == 4
    assert io["read"] == 0
