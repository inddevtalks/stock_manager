import { useEffect, useMemo, useState } from "react";
import {
  Activity as ActivityIcon,
  Download,
  Search,
} from "lucide-react";
import { api } from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { useToast } from "../context/ToastContext";
import { csvEscape, initials, num } from "../lib/format";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  RefreshButton,
} from "../components/ui";

const ACTION_LABELS = {
  "stock_in.add": "Stock added",
  "stock_in.update": "Stock entry updated",
  "stock_in.delete": "Stock entry deleted",
  "stock_in.import": "Stock imported",
  "stock_out.take": "Stock taken out",
  "stock_out.request": "Stock-out requested",
  "stock_out.approve": "Request approved",
  "stock_out.reject": "Request rejected",
  "stock_out.undo": "Take-out undone",
  "stock_out.cancel": "Request cancelled",
  "member.add": "Member added",
  "member.delete": "Member removed",
  "settings.update": "Settings updated",
  "profile.update": "Profile updated",
  "password.change": "Password changed",
  "column.add": "Column added",
  "column.delete": "Column removed",
  "suggestion.add": "Suggestion added",
  "suggestion.status": "Suggestion reviewed",
};

function labelFor(action) {
  return ACTION_LABELS[action] || action || "Action";
}

function badgeClass(action = "") {
  if (action.includes("delete") || action.includes("reject") || action.includes("cancel")) return "badge-out";
  if (action.startsWith("stock_in")) return "badge-in";
  if (action.startsWith("stock_out")) return "badge-pending";
  return "badge-neutral";
}

function stamp(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Activity() {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("all");

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (action !== "all") params.set("action", action);
    params.set("limit", "500");
    return `?${params.toString()}`;
  }, [search, action]);

  const { data, loading, error, reload } = useFetch(() => api.activity(query), [query]);
  const records = data?.records || [];
  const summary = data?.summary || { events: 0, actors: 0, actions: 0 };

  const actionOptions = useMemo(() => {
    const seen = new Map();
    records.forEach((row) => seen.set(row.action, labelFor(row.action)));
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [records]);

  function exportCsv() {
    if (!records.length) {
      toast.info("Nothing to export", "There are no activities to export yet.");
      return;
    }
    const header = ["When", "Who", "Action", "Details", "Record"];
    const rows = records.map((row) => [
      row.created_at || "",
      row.actor || "",
      labelFor(row.action),
      row.summary || "",
      row.entity ? `${row.entity}${row.entity_id ? ` #${row.entity_id}` : ""}` : "",
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Export ready", `${records.length} activities exported to CSV.`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <ActivityIcon size={12} /> Workspace audit log
          </span>
          <h1 className="page-title">Activity</h1>
          <p className="page-sub">Everything that has happened in your workspace, in one place.</p>
        </div>
        <div className="head-actions">
          <RefreshButton />
        </div>
      </div>

      <div className="mini-stats three">
        <div className="mini-stat">
          <span className="stat-icon">
            <ActivityIcon size={17} />
          </span>
          <div>
            <strong>{num(summary.events)}</strong>
            <span>Recent activities</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon blue">
            <ActivityIcon size={17} />
          </span>
          <div>
            <strong>{num(summary.actors)}</strong>
            <span>People involved</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon green">
            <ActivityIcon size={17} />
          </span>
          <div>
            <strong>{num(summary.actions)}</strong>
            <span>Action types</span>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              className="input"
              placeholder="Search action, person or details..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <select className="select" value={action} onChange={(event) => setAction(event.target.value)}>
            <option value="all">All actions</option>
            {actionOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button className="btn btn-outline btn-sm" onClick={exportCsv}>
            <Download size={14} /> Export
          </button>
          <span className="toolbar-count">{records.length} activities</span>
        </div>

        {loading ? (
          <LoadingRows rows={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : records.length === 0 ? (
          <EmptyState
            icon={<ActivityIcon size={22} />}
            title={search || action !== "all" ? "No matching activities" : "No activity yet"}
            message={
              search || action !== "all"
                ? "Try a different search or action filter."
                : "Stock in, stock out, approvals, edits and deletions will be recorded here."
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>Action</th>
                    <th>Details</th>
                    <th>Record</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((row) => (
                    <tr key={row.id}>
                      <td className="muted small">{stamp(row.created_at)}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="avatar" style={{ width: 28, height: 28, fontSize: 10 }}>
                            {initials(row.actor || "?")}
                          </span>
                          <strong>{row.actor || "—"}</strong>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${badgeClass(row.action)} no-dot`}>
                          {labelFor(row.action)}
                        </span>
                      </td>
                      <td className="small">{row.summary || "—"}</td>
                      <td className="muted small">
                        {row.entity
                          ? `${row.entity}${row.entity_id ? ` #${row.entity_id}` : ""}`
                          : "—"}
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
                        {initials(row.actor || "?")}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong>{row.actor || "—"}</strong>
                        <span>{stamp(row.created_at)}</span>
                      </div>
                    </div>
                    <span className={`badge ${badgeClass(row.action)} no-dot`}>
                      {labelFor(row.action)}
                    </span>
                  </div>
                  <div className="muted small" style={{ marginBottom: 10 }}>
                    {row.summary || "—"}
                  </div>
                  <div className="item-card-stats">
                    <div>
                      <span>Record</span>
                      <strong>
                        {row.entity
                          ? `${row.entity}${row.entity_id ? ` #${row.entity_id}` : ""}`
                          : "—"}
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
