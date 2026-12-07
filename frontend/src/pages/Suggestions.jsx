import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  MessageSquare,
  Search,
} from "lucide-react";
import { api } from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { useToast } from "../context/ToastContext";
import { csvEscape, dateTime, initials, num } from "../lib/format";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  Modal,
  RefreshButton,
} from "../components/ui";

const TABS = [
  { value: "all", label: "All suggestions" },
  { value: "pending", label: "Pending" },
  { value: "reviewed", label: "Reviewed" },
  { value: "implemented", label: "Implemented" },
  { value: "rejected", label: "Rejected" },
];

const STATUS_CLASS = {
  pending: "badge-pending",
  reviewed: "badge-neutral",
  implemented: "badge-in",
  rejected: "badge-out",
};

function StatusBadge({ status }) {
  return (
    <span className={`badge ${STATUS_CLASS[status] || "badge-neutral"} no-dot`}>
      {status || "pending"}
    </span>
  );
}

export default function Suggestions() {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewForm, setReviewForm] = useState({ status: "reviewed", admin_note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (status !== "all") params.set("status", status);
    return `?${params.toString()}`;
  }, [search, status]);

  const { data, loading, error: loadError, reload } = useFetch(
    () => api.suggestions(query),
    [query]
  );
  const records = data?.records || [];
  const summary = data?.summary || { total: 0, pending: 0 };

  function openReview(row) {
    setReviewTarget(row);
    setReviewForm({ status: row.status === "pending" ? "reviewed" : row.status, admin_note: row.admin_note || "" });
    setError("");
  }

  async function saveReview() {
    if (!reviewTarget) return;
    setBusy(true);
    setError("");
    try {
      await api.updateSuggestionStatus(reviewTarget.id, reviewForm);
      toast.success("Suggestion updated", `${reviewTarget.author}'s suggestion is now ${reviewForm.status}.`);
      setReviewTarget(null);
      window.dispatchEvent(new Event("sm:refresh"));
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    if (!records.length) {
      toast.info("Nothing to export", "There are no suggestions to export yet.");
      return;
    }
    const header = ["Date", "From", "Role", "Suggestion", "Status", "Admin note", "Reviewed by"];
    const rows = records.map((row) => [
      row.created_at || "",
      row.author || "",
      row.user_id ? "member" : "",
      row.message || "",
      row.status || "pending",
      row.admin_note || "",
      row.reviewed_by || "",
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `suggestions-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Export ready", `${records.length} suggestions exported to CSV.`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <MessageSquare size={12} /> Team feedback · NGO workspace
          </span>
          <h1 className="page-title">Suggestions</h1>
          <p className="page-sub">
            Review what the team is asking for and keep everyone updated on its status.
          </p>
        </div>
        <div className="head-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="mini-stats three">
        <div className="mini-stat">
          <span className="stat-icon">
            <MessageSquare size={17} />
          </span>
          <div>
            <strong>{num(summary.total)}</strong>
            <span>Suggestions</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon amber">
            <Clock size={17} />
          </span>
          <div>
            <strong>{num(summary.pending)}</strong>
            <span>Pending review</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon green">
            <CheckCircle2 size={17} />
          </span>
          <div>
            <strong>{num(records.filter((row) => row.status === "implemented").length)}</strong>
            <span>Implemented</span>
          </div>
        </div>
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 14 }}>
        {TABS.map((tab) => (
          <button
            key={tab.value}
            className={`tab${status === tab.value ? " active" : ""}`}
            onClick={() => setStatus(tab.value)}
          >
            {tab.label}
            {tab.value === "pending" && summary.pending > 0 && (
              <span className="tab-count">{summary.pending}</span>
            )}
          </button>
        ))}
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              className="input"
              placeholder="Search suggestion or author..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <button className="btn btn-outline btn-sm" onClick={exportCsv}>
            <Download size={14} /> Export
          </button>
          <span className="toolbar-count">{records.length} suggestions</span>
        </div>

        {loading ? (
          <LoadingRows rows={5} />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={reload} />
        ) : records.length === 0 ? (
          <EmptyState
            icon={<MessageSquare size={22} />}
            title={search || status !== "all" ? "No matching suggestions" : "No suggestions yet"}
            message={
              search || status !== "all"
                ? "Try a different search or status tab."
                : "Team suggestions will appear here as soon as they are submitted."
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>From</th>
                    <th>Suggestion</th>
                    <th>Status</th>
                    <th>Admin note</th>
                    <th className="actions">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((row) => (
                    <tr key={row.id}>
                      <td className="muted small">{dateTime(row.created_at)}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="avatar" style={{ width: 28, height: 28, fontSize: 10 }}>
                            {initials(row.author || "?")}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <strong>{row.author}</strong>
                            <span className="muted small">{row.reviewed_by ? `By ${row.reviewed_by}` : ""}</span>
                          </div>
                        </div>
                      </td>
                      <td className="small">{row.message}</td>
                      <td><StatusBadge status={row.status} /></td>
                      <td className="muted small">{row.admin_note || "—"}</td>
                      <td className="actions">
                        <button className="btn btn-outline btn-sm" onClick={() => openReview(row)}>
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="item-cards">
              {records.map((row) => (
                <div className="item-card" key={row.id}>
                  <div className="item-card-top">
                    <div className="cell-item">
                      <span className="avatar" style={{ width: 32, height: 32, fontSize: 10 }}>
                        {initials(row.author || "?")}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong>{row.author}</strong>
                        <span>{dateTime(row.created_at)}</span>
                      </div>
                    </div>
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="muted small" style={{ marginBottom: 10 }}>{row.message}</div>
                  {row.admin_note && (
                    <div className="muted small" style={{ marginBottom: 10 }}>
                      <strong>Note:</strong> {row.admin_note}
                    </div>
                  )}
                  <div className="item-card-actions">
                    <button className="btn btn-outline btn-sm" onClick={() => openReview(row)}>
                      Review
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Review suggestion"
        subtitle={reviewTarget ? `${reviewTarget.author} · ${dateTime(reviewTarget.created_at)}` : ""}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setReviewTarget(null)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={saveReview} disabled={busy}>
              {busy ? "Saving..." : "Save status"}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <div className="field span-2">
            <label>Suggestion</label>
            <div className="suggestion-quote">{reviewTarget?.message}</div>
          </div>
          <div className="field span-2">
            <label htmlFor="sg-status">Status</label>
            <select
              id="sg-status"
              className="select"
              value={reviewForm.status}
              onChange={(event) => setReviewForm((current) => ({ ...current, status: event.target.value }))}
            >
              <option value="pending">Pending</option>
              <option value="reviewed">Reviewed</option>
              <option value="implemented">Implemented</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="field span-2">
            <label htmlFor="sg-note">Note to the team</label>
            <textarea
              id="sg-note"
              className="textarea"
              placeholder="Add context or next steps..."
              value={reviewForm.admin_note}
              onChange={(event) => setReviewForm((current) => ({ ...current, admin_note: event.target.value }))}
            />
          </div>
          {error && <div className="form-error span-2">{error}</div>}
        </div>
      </Modal>
    </>
  );
}
