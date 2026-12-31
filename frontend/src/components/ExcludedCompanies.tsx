import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "../api/client";
import { formatStatusDate } from "./JobTable";

/** Window listing the companies hidden from every search. */
export function ExcludedCompanies({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { data, error } = useQuery({
    queryKey: ["excluded-companies"],
    queryFn: api.listExcludedCompanies,
    refetchOnMount: "always",
  });

  useEffect(() => {
    // No close() on cleanup: its close event would shut the window when StrictMode mounts twice.
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="window"
      data-testid="excluded-companies"
      aria-label="Excluded companies"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()} // a click on the backdrop
      onKeyDown={(e) => e.stopPropagation()} // Escape closes this window only, not the details pane
    >
      <div className="window-body">
        <button className="close-btn" aria-label="Close excluded companies" title="Close (Esc)" onClick={onClose}>
          ×
        </button>
        <h2>Excluded companies{data ? ` (${data.length})` : ""}</h2>
        <p className="details-sub">Their jobs never show in your searches.</p>
        {error && <p className="error">{error.message}</p>}
        {data?.length === 0 && <p>None yet. Use the X next to a company in the results to exclude it.</p>}
        <ul className="excluded-list">
          {data?.map((c) => (
            <li key={c.company}>
              <span>{c.company}</span>
              <span className="muted">{formatStatusDate(c.excluded_at)}</span>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
