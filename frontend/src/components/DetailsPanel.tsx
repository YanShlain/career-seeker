import { useEffect, useState } from "react";
import { api, type PipelineJob } from "../api/client";
import { formatGrowth } from "./JobTable";

interface Props {
  job: PipelineJob | null;
  onUpdated: () => void;
  /** The user opened the posting on LinkedIn. */
  onView: (job: PipelineJob) => void;
  onClose: () => void;
}

const STAGES = [
  "viewed",
  "applied",
  "screening",
  "interview",
  "offer",
  "hired",
  "withdrawn",
  "rejected",
  "closed",
  "no_response",
];

/** The posting itself: LinkedIn's page text without what follows it and without runs of blank lines. */
export function cleanDescription(text: string | undefined): string {
  return (text ?? "")
    .split(/\n\s*Set alert for similar jobs/)[0]
    .replace(/\n[^\w\n]*more\s*$/, "")
    .replace(/\n\s*\n\s*/g, "\n\n")
    .trim();
}

/** Now, as a date-time input wants it: local time to the minute. */
function localNow(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Everything about one job, in a pane on the right of the table. */
export function DetailsPanel({ job, onUpdated, onView, onClose }: Props) {
  const [when, setWhen] = useState(localNow);
  const [notes, setNotes] = useState("");
  const [withWhom, setWithWhom] = useState("");
  const [type, setType] = useState("other");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!job) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [job, onClose]);

  const jobId = job?.job_id;
  useEffect(() => setWhen(localNow()), [jobId]);

  if (!job) return null;

  const addInterview = async () => {
    try {
      await api.addInterview(job.job_id, {
        datetime: new Date(when).toISOString(),
        with_whom: withWhom,
        interview_type: type,
        notes,
      });
      setError(null);
      setWhen(localNow());
      setNotes("");
      setWithWhom("");
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the event");
    }
  };

  const updateStage = async (stage: string) => {
    try {
      await api.updateJob(job.job_id, { progress_stage: stage });
      setError(null);
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the stage");
    }
  };

  const description = cleanDescription(job.description);
  const interviews = [...(job.interviews ?? [])].sort((a, b) => Date.parse(a.datetime) - Date.parse(b.datetime));

  return (
    // The key puts the pane back at its top when another job is selected.
    <aside key={job.job_id} className="details-panel" data-testid="details-panel" aria-label="Job details">
      <button
        className="close-btn"
        data-testid="details-close"
        aria-label="Close details"
        title="Close (Esc)"
        onClick={onClose}
      >
        ×
      </button>
      <h2>{job.position}</h2>
      <p className="details-sub">{[job.company, job.location, job.work_type].filter(Boolean).join(" · ")}</p>
      {job.top_applicant && (
        <p>
          <span className="badge badge-top-applicant" data-testid="top-applicant-tag">
            Top applicant
          </span>{" "}
          LinkedIn says you'd be a top applicant
        </p>
      )}
      <div className="details-actions">
        <label>
          Progress stage{" "}
          <select
            data-testid="details-progress"
            value={job.progress_stage ?? ""}
            onChange={(e) => updateStage(e.target.value)}
          >
            {!job.progress_stage && (
              <option value="" disabled>
                — not set —
              </option>
            )}
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {/^https?:\/\//i.test(job.url) && (
          <a
            className="button"
            data-testid="details-open"
            href={job.url}
            target="_blank"
            rel="noreferrer"
            onClick={() => onView(job)}
            onAuxClick={(e) => e.button === 1 && onView(job)}
          >
            Open on LinkedIn
          </a>
        )}
      </div>
      {error && (
        <p role="alert" className="error" data-testid="details-error">
          {error}
        </p>
      )}
      <ul className="facts">
        <li>Score: {job.match_score?.toFixed(1) ?? "—"}</li>
        <li>Published: {job.published || "—"}</li>
        <li>Applicants: {job.applicant_count || "—"}</li>
        <li>Employees: {job.employees_on_linkedin?.toLocaleString() ?? job.company_size ?? "—"}</li>
        <li data-testid="details-growth">
          2-year growth: {formatGrowth(job.headcount_growth_pct) ?? "—"}
          {job.fast_growing && (
            <>
              {" "}
              <span className="badge" data-testid="fast-growing-tag">
                Fast growing
              </span>
            </>
          )}
        </li>
      </ul>
      <h3>Interview timeline</h3>
      {interviews.length > 0 && (
        <ul className="timeline">
          {interviews.map((ev) => (
            <li key={ev.id}>
              {new Date(ev.datetime).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} — {ev.interview_type} with {ev.with_whom || "—"}:{" "}
              {ev.notes || "(no notes)"}
            </li>
          ))}
        </ul>
      )}
      <div className="interview-form">
        <input
          type="datetime-local"
          data-testid="interview-date"
          aria-label="Date and time"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
        <input
          placeholder="With whom"
          aria-label="With whom"
          value={withWhom}
          onChange={(e) => setWithWhom(e.target.value)}
        />
        <select aria-label="Interview type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="phone">phone</option>
          <option value="video">video</option>
          <option value="onsite">onsite</option>
          <option value="technical">technical</option>
          <option value="behavioral">behavioral</option>
          <option value="other">other</option>
        </select>
        <input placeholder="Notes" aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <button onClick={addInterview} disabled={!when}>Add event</button>
      </div>
      {description && (
        <>
          <h3>About the job</h3>
          <div className="description" data-testid="details-description">
            {description}
          </div>
        </>
      )}
    </aside>
  );
}
