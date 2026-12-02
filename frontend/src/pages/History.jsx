import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  Download,
  History as HistoryIcon,
  PackageMinus,
  Search,
  Users,
} from "lucide-react";
import { api } from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { useToast } from "../context/ToastContext";
import { csvEscape, initials, num } from "../lib/format";
import { EmptyState, ErrorState, LoadingRows, RefreshButton } from "../components/ui";

function groupRecords(records) {
  const map = new Map();
  records.forEach((row) => {
    const key = row.batch_id || `single-${row.id}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        id: row.id,
        batch_id: row.batch_id,
        status: row.status || "pending",
        member_id: row.member_id,
        member_name: row.member_name,
        taken_by: row.taken_by,
        department: row.department,
        purpose: row.purpose,
        note: row.note,
        taken_at: row.taken_at,
        created_by: row.created_by,
        approved_at: row.approved_at,
        approved_by: row.approved_by,
        lines: [],
      };
      map.set(key, group);
    }
    group.lines.push(row);
  });
  return [...map.values()];
}

function groupTotal(group) {
  return group.lines.reduce((total, line) => total + Number(line.quantity || 0), 0);
}

function StatusBadge({ status }) {
  const s = status || "pending";
  const cls = s === "approved" ? "badge-brand" : s === "rejected" ? "badge-out" : "badge-pending";
  return <span className={`badge ${cls} no-dot`}>{s}</span>;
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

export default function History() {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, loading, error, reload } = useFetch(() => api.stockOut("?sort=newest"), []);

  const records = data?.records || [];
  const allGroups = useMemo(() => groupRecords(records), [records]);

  const stats = useMemo(() => {
    const approved = allGroups.filter((group) => group.status === "approved");
    const people = new Set(
      allGroups.map((group) => group.taken_by).filter((name) => Boolean(name))
    );
    return {
      requests: allGroups.length,
      taken: approved.length,
      units: approved.reduce((total, group) => total + groupTotal(group), 0),
      people: people.size,
    };
  }, [allGroups]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allGroups.filter((group) => {
      if (status !== "all" && group.status !== status) return false;
      const day = (group.taken_at || "").slice(0, 10);
      if (from && day && day < from) return false;
      if (to && day && day > to) return false;
      if (!term) return true;
      const haystack = [
        group.taken_by,
        group.department,
        group.purpose,
        group.approved_by,
        ...group.lines.map((line) => line.item_name),
        ...group.lines.map((line) => line.item_category),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [allGroups, status, from, to, search]);

  function exportCsv() {
    if (!rows.length) {
      toast.info("Nothing to export", "No history matches these filters.");
      return;
    }
    const header = [
      "Date & time",
      "Taken by",
      "Department",
      "Item",
      "Category",
      "Quantity",
      "Status",
      "Purpose",
      "Approved by",
      "Approved at",
    ];
    const lines = [];
    rows.forEach((group) => {
      group.lines.forEach((line) => {
        lines.push([
          group.taken_at || "",
          group.taken_by,
          group.department || "",
          line.item_name,
          line.item_category,
          line.quantity,
          group.status,
          group.purpose || "",
          group.approved_by || "",
          group.approved_at || "",
        ]);
      });
    });
    const csv = [header, ...lines].map((row) => row.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-out-history-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Export ready", `${rows.length} requests exported.`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <HistoryIcon size={12} /> Audit log · Stock Out
          </span>
          <h1 className="page-title">Stock Out History</h1>
          <p className="page-sub">
            A complete record of who took what, and exactly when.
          </p>
        </div>
        <div className="head-actions">
          <RefreshButton />
          <Link to="/stock-out" className="btn btn-primary">
            <ArrowUpFromLine size={16} /> Open Stock Out
          </Link>
        </div>
      </div>

      <div className="mini-stats four">
        <div className="mini-stat">
          <span className="stat-icon">
            <PackageMinus size={17} />
          </span>
          <div>
            <strong>{num(stats.requests)}</strong>
            <span>Total requests</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon green">
            <CheckCircle2 size={17} />
          </span>
          <div>
            <strong>{num(stats.taken)}</strong>
            <span>Requests taken</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon rose">
            <ArrowUpFromLine size={17} />
          </span>
          <div>
            <strong>{num(stats.units)}</strong>
            <span>Units taken out</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon blue">
            <Users size={17} />
          </span>
          <div>
            <strong>{num(stats.people)}</strong>
            <span>People</span>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              className="input"
              placeholder="Search person, item, department or purpose…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <select className="select" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="approved">Taken (approved)</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>
          <div className="date-range">
            <span className="date-range-label">
              <Clock size={14} /> From
            </span>
            <input
              className="input"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
            <span className="date-range-label">To</span>
            <input
              className="input"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
          <button className="btn btn-outline btn-sm" onClick={exportCsv}>
            <Download size={14} /> Export
          </button>
          <span className="toolbar-count">
            {rows.length} request{rows.length === 1 ? "" : "s"}
          </span>
        </div>

        {loading ? (
          <LoadingRows rows={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<HistoryIcon size={22} />}
            title={allGroups.length ? "No matching history" : "No stock-out history yet"}
            message={
              allGroups.length
                ? "Try a different search, status or date range."
                : "Every stock-out request — who took it, what they took and when — will appear here."
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Member</th>
                    <th>Items</th>
                    <th className="num">Qty</th>
                    <th>Status</th>
                    <th>Purpose</th>
                    <th>Approved by</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((group) => (
                    <tr key={group.key}>
                      <td>
                        <div className="cell-item">
                          <span className="item-glyph">
                            <Clock size={14} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: 13 }}>{stamp(group.taken_at)}</strong>
                            <span>{group.created_by ? `Raised by ${group.created_by}` : "—"}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="avatar" style={{ width: 28, height: 28, fontSize: 10 }}>
                            {initials(group.taken_by)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600 }}>{group.taken_by}</div>
                            <div className="muted small">{group.department || "No department"}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="req-items">
                          {group.lines.map((line) => (
                            <span className="req-chip" key={line.id}>
                              <span className="req-chip-name">{line.item_name}</span>
                              <span className="req-chip-qty">×{num(line.quantity)}</span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="num strong">{num(groupTotal(group))}</td>
                      <td>
                        <StatusBadge status={group.status} />
                      </td>
                      <td className="muted small">{group.purpose || "—"}</td>
                      <td className="muted small">
                        {group.approved_by || "—"}
                        {group.approved_at ? (
                          <div style={{ fontSize: 11 }}>{stamp(group.approved_at)}</div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="item-cards">
              {rows.map((group) => (
                <div className="item-card" key={group.key}>
                  <div className="item-card-top">
                    <div className="cell-item">
                      <span className="avatar" style={{ width: 34, height: 34, fontSize: 11 }}>
                        {initials(group.taken_by)}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong>{group.taken_by}</strong>
                        <span>
                          {group.department || "No department"} · {stamp(group.taken_at)}
                        </span>
                      </div>
                    </div>
                    <StatusBadge status={group.status} />
                  </div>

                  <div className="req-items">
                    {group.lines.map((line) => (
                      <span className="req-chip" key={line.id}>
                        <span className="req-chip-name">{line.item_name}</span>
                        <span className="req-chip-qty">×{num(line.quantity)}</span>
                      </span>
                    ))}
                  </div>

                  {group.purpose && (
                    <div className="muted small" style={{ margin: "10px 0" }}>
                      {group.purpose}
                    </div>
                  )}

                  <div className="item-card-stats">
                    <div>
                      <span>Total qty</span>
                      <strong>{num(groupTotal(group))}</strong>
                    </div>
                    <div>
                      <span>Items</span>
                      <strong>{group.lines.length}</strong>
                    </div>
                    <div>
                      <span>Approved by</span>
                      <strong>{group.approved_by || "—"}</strong>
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
