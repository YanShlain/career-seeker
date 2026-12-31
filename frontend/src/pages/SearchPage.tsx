import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type JobRow } from "../api/client";
import { DetailsPanel } from "../components/DetailsPanel";
import { ExcludedCompanies } from "../components/ExcludedCompanies";
import { JobTable } from "../components/JobTable";
import { PinIcon, SearchIcon } from "../components/icons";
import { RecentInput } from "../components/RecentInput";
import { MAX_PAGES, useSearch } from "../state/SearchContext";

/** 83_400 ms -> "01:23"; past an hour the minutes keep counting ("75:02"). */
function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** A rejected position never shows in the search results. */
const REJECTED = "rejected";

export function SearchPage() {
  // The form, results and a running search live in SearchProvider, so they survive a tab switch.
  const {
    keywords,
    setKeywords,
    location,
    setLocation,
    maxDays,
    setMaxDays,
    minScore,
    setMinScore,
    onsite,
    setOnsite,
    hybrid,
    setHybrid,
    topOnly,
    setTopOnly,
    maxPages,
    setMaxPages,
    rows,
    setRows,
    error,
    setError,
    warnings,
    loading,
    progress,
    elapsedMs,
    stopped,
    lastRun,
    runSearch,
    loadMore,
    stopSearch,
  } = useSearch();
  const recent = useQuery({ queryKey: ["recent-searches"], queryFn: api.getRecentSearches });
  const [selectedJob, setSelectedJob] = useState<JobRow | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);

  // Back from the Pipeline page: bring kept rows in step with stages changed there.
  useEffect(() => {
    if (rows.length === 0) return;
    let cancelled = false;
    api
      .listPipeline()
      .then((staged) => {
        if (cancelled) return;
        const stages = new Map(staged.map((j) => [j.job_id, j.progress_stage ?? null]));
        setRows((prev) =>
          prev
            .map((r) => ({ ...r, progress_stage: stages.get(r.job_id) ?? null }))
            .filter((r) => r.progress_stage !== REJECTED)
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Once per visit to the page; rows that arrive later come from the backend up to date.
  }, []);

  const dropRows = (gone: (r: JobRow) => boolean) => {
    setRows((prev) => prev.filter((r) => !gone(r)));
  };

  const excludeCompany = async (row: JobRow) => {
    try {
      await api.excludeCompany(row.company);
      const key = row.company.trim().toLowerCase();
      dropRows((r) => r.company.trim().toLowerCase() === key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not exclude company");
    }
  };

  const excludePosition = async (row: JobRow) => {
    try {
      await api.excludePosition({ position_id: row.job_id, company: row.company, position: row.position });
      dropRows((r) => r.job_id === row.job_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not exclude position");
    }
  };

  const openDetails = async (job: JobRow) => {
    setSelectedJob(job);
    try {
      const full = await api.getJob(job.job_id);
      // Ignore a late response if the panel was closed or switched meanwhile.
      setSelectedJob((prev) => (prev && prev.job_id === job.job_id ? full : prev));
      // Keep the row in step with a Status changed in the details panel; Rejected leaves the results.
      setRows((prev) =>
        full.progress_stage === REJECTED
          ? prev.filter((r) => r.job_id !== full.job_id)
          : prev.map((r) =>
              r.job_id === full.job_id ? { ...r, progress_stage: full.progress_stage ?? null } : r
            )
      );
    } catch {
      setSelectedJob((prev) => (prev && prev.job_id === job.job_id ? job : prev));
    }
  };

  /** Opening a posting on LinkedIn marks a job without a status as viewed. */
  const markViewed = async (job: JobRow) => {
    if (job.progress_stage) return;
    try {
      const full = await api.markViewed(job.job_id);
      setRows((prev) =>
        prev.map((r) => (r.job_id === full.job_id ? { ...r, progress_stage: full.progress_stage } : r))
      );
      setSelectedJob((prev) => (prev?.job_id === full.job_id ? full : prev));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mark the job as viewed");
    }
  };

  return (
    <div className={selectedJob ? "page split with-details" : "page split"}>
      <div className="main-pane fill">
        <div className="page-header">
          <h1>Search</h1>
          <div className="search-status">
            {elapsedMs !== null && (
              <div data-testid="search-elapsed" className={loading ? "running" : ""}>
                {loading ? "Searching… " : stopped ? "Search stopped after " : "Search took "}
                {formatDuration(elapsedMs)}
              </div>
            )}
            {loading && progress && (
              <div data-testid="search-progress">
                Checked {progress.processed} of {progress.total} jobs · {rows.length} shown
              </div>
            )}
            {stopped && !loading && (
              <div data-testid="search-stopped">
                {progress
                  ? `Stopped after checking ${progress.processed} of ${progress.total} jobs`
                  : "Stopped before LinkedIn returned any jobs"}
              </div>
            )}
            {elapsedMs !== null && !loading && (
              <div data-testid="results-count">Total results: {rows.length}</div>
            )}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        {warnings.map((w) => (
          <div key={w} className="warning" role="status" data-testid="search-warning">
            {w}
          </div>
        ))}
        <div className="search-form">
          <div className="search-row">
            <RecentInput
              id="search-keywords"
              label="Keywords"
              icon={<SearchIcon />}
              value={keywords}
              onChange={setKeywords}
              options={recent.data?.keywords ?? []}
              onOpen={recent.refetch}
            />
            <RecentInput
              id="search-location"
              label="Location"
              icon={<PinIcon />}
              value={location}
              onChange={setLocation}
              options={recent.data?.locations ?? []}
              onOpen={recent.refetch}
            />
            <button data-testid="search-button" className="primary" onClick={runSearch} disabled={loading}>
              {loading ? "Searching…" : "Search"}
            </button>
            {loading && (
              <button
                data-testid="stop-button"
                className="danger"
                onClick={stopSearch}
                title="Stop fetching jobs; the results found so far stay"
              >
                Stop
              </button>
            )}
          </div>
          <div className="chips">
            <label className="chip">
              Max age (days)
              <input
                data-testid="max-days"
                type="number"
                placeholder="Any"
                min={1}
                max={365}
                value={maxDays}
                onChange={(e) => setMaxDays(e.target.value)}
              />
            </label>
            <label className="chip">
              Min match score
              <input
                data-testid="min-score"
                type="number"
                placeholder="Any"
                min={0}
                max={100}
                value={minScore}
                onChange={(e) => setMinScore(e.target.value)}
              />
            </label>
            <label className="chip">
              Pages
              <input
                data-testid="max-pages"
                type="number"
                min={1}
                max={MAX_PAGES}
                value={maxPages}
                onChange={(e) => setMaxPages(e.target.value)}
              />
            </label>
            <label className="chip" title="With neither On-site nor Hybrid ticked, any work type is searched">
              <input
                data-testid="work-onsite"
                type="checkbox"
                checked={onsite}
                onChange={(e) => setOnsite(e.target.checked)}
              />
              On-site
            </label>
            <label className="chip" title="Show only the results where LinkedIn says you'd be a top applicant">
              <input
                data-testid="top-applicant-only"
                type="checkbox"
                checked={topOnly}
                onChange={(e) => setTopOnly(e.target.checked)}
              />
              Top applicant only
            </label>
            <label className="chip" title="With neither On-site nor Hybrid ticked, any work type is searched">
              <input
                data-testid="work-hybrid"
                type="checkbox"
                checked={hybrid}
                onChange={(e) => setHybrid(e.target.checked)}
              />
              Hybrid
            </label>
            <button
              type="button"
              className="push-right"
              data-testid="excluded-companies-button"
              onClick={() => setShowExcluded(true)}
            >
              Excluded companies
            </button>
          </div>
        </div>
        <div data-testid="results-table" className="table-area">
          <JobTable
            rows={rows}
            onOpen={openDetails}
            onView={markViewed}
            topOnly={topOnly}
            onClearTopOnly={() => setTopOnly(false)}
            selectedId={selectedJob?.job_id}
            empty={loading ? "Searching LinkedIn…" : elapsedMs === null ? "Run a search to see jobs here" : "No jobs to show"}
            onExcludeCompany={excludeCompany}
            onExcludePosition={excludePosition}
          />
        </div>
        {lastRun && !loading && (
          <div className="load-more">
            {lastRun.hasMore === false ? (
              <span data-testid="load-more-end">LinkedIn has no more results for this search</span>
            ) : lastRun.filters.max_pages >= MAX_PAGES ? (
              <span data-testid="load-more-end">Reached the limit of {MAX_PAGES} pages</span>
            ) : (
              <button
                data-testid="load-more-button"
                onClick={loadMore}
                title="Read more LinkedIn result pages for the same search and add the new jobs"
              >
                Load more
              </button>
            )}
          </div>
        )}
      </div>
      {showExcluded && <ExcludedCompanies onClose={() => setShowExcluded(false)} />}
      <DetailsPanel
        job={selectedJob}
        onView={markViewed}
        onUpdated={() => selectedJob && openDetails(selectedJob)}
        onClose={() => setSelectedJob(null)}
      />
    </div>
  );
}
