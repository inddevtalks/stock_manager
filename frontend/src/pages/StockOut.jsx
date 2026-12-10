import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  MessageSquare,
  PackageMinus,
  Plus,
  Search,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";
import { csvEscape, dateTime, initials, num } from "../lib/format";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingRows,
  Modal,
  RefreshButton,
} from "../components/ui";

const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "item", label: "Item (A–Z)" },
  { value: "quantity", label: "Highest quantity" },
];

function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
}

function nowLocal() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function formatDate(value) {
  if (!value) return "—";
  return dateTime(value);
}

function emptyForm() {
  return {
    lines: [],
    member_id: null,
    taken_by: "",
    department: "",
    purpose: "",
    note: "",
    taken_at: nowLocal(),
  };
}

function StatusBadge({ status }) {
  const s = status || "pending";
  const cls = s === "approved" ? "badge-brand" : s === "rejected" ? "badge-out" : "badge-pending";
  return <span className={`badge ${cls} no-dot`}>{s}</span>;
}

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

export default function StockOut() {
  const toast = useToast();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState("all");
  const [itemFilter, setItemFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [defaulted, setDefaulted] = useState(false);
  const [sort, setSort] = useState("newest");
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(() => emptyForm());
  const [itemSearch, setItemSearch] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [undoTarget, setUndoTarget] = useState(null);
  const [detailGroup, setDetailGroup] = useState(null);
  const itemSearchRef = useRef(null);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const [suggestionText, setSuggestionText] = useState("");
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const { data: suggestionsData, reload: reloadSuggestions } = useFetch(
    () => api.suggestions(""),
    []
  );
  const mySuggestions = suggestionsData?.records || [];

  function suggestionBadge(status) {
    const cls =
      status === "implemented"
        ? "badge-in"
        : status === "rejected"
        ? "badge-out"
        : status === "reviewed"
        ? "badge-neutral"
        : "badge-pending";
    return <span className={`badge ${cls} no-dot`}>{status || "pending"}</span>;
  }

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (memberFilter !== "all") params.set("member_id", memberFilter);
    if (itemFilter !== "all") params.set("stationery_id", itemFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);
    params.set("sort", sort);
    return `?${params.toString()}`;
  }, [search, memberFilter, itemFilter, statusFilter, sort]);

  const { data, loading, error, reload } = useFetch(() => api.stockOut(query), [query]);
  const { data: membersData } = useFetch(() => api.members(""), []);
  // Always keep an accurate pending count, independent of the active tab.
  const { data: pendingData, reload: reloadPending } = useFetch(
    () => api.stockOut("?status=pending"),
    []
  );
  const members = membersData || [];

  const records = data?.records || [];
  const summary = data?.summary || {
    records: 0,
    requests: 0,
    pending_requests: 0,
    approved_requests: 0,
    approved_records: 0,
    pending_records: 0,
    units_out: 0,
    pending_units: 0,
    people: 0,
    items: 0,
    remaining_units: 0,
    in_items: 0,
  };
  const items = data?.items || [];

  const itemOptions = useMemo(
    () => Array.from(new Map(records.map((r) => [r.stationery_id, r.item_name])).entries()),
    [records]
  );
  const groups = useMemo(() => groupRecords(records), [records]);
  const pendingRequests =
    pendingData?.summary?.pending_requests ??
    summary.pending_requests ??
    summary.pending_records ??
    0;

  useEffect(() => {
    if (!defaulted && isAdmin && pendingRequests > 0) {
      setStatusFilter("pending");
      setDefaulted(true);
    }
  }, [pendingRequests, isAdmin, defaulted]);

  const selectedLineIds = useMemo(
    () => new Set(form.lines.map((line) => String(line.stationery_id))),
    [form.lines]
  );
  const filteredItems = useMemo(() => {
    const term = itemSearch.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (item) =>
        String(item.name || "").toLowerCase().includes(term) ||
        String(item.category || "").toLowerCase().includes(term)
    );
  }, [items, itemSearch]);

  async function submitSuggestion(event) {
    event.preventDefault();
    setSuggestionError("");
    if (!suggestionText.trim()) {
      setSuggestionError("Write your suggestion first.");
      return;
    }
    setSuggestionBusy(true);
    try {
      await api.createSuggestion({ message: suggestionText.trim() });
      toast.success("Suggestion sent", "An admin can now review it. Track its status below.");
      setSuggestionOpen(false);
      setSuggestionText("");
      reloadSuggestions();
      window.dispatchEvent(new Event("sm:refresh"));
    } catch (err) {
      setSuggestionError(err.message);
    } finally {
      setSuggestionBusy(false);
    }
  }

  function openCreate() {
    setForm(emptyForm());
    setItemSearch("");
    setFormError("");
    setModal({ type: "create" });
  }

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function addLine(item) {
    setForm((current) => {
      if (current.lines.some((line) => String(line.stationery_id) === String(item.id))) {
        return current;
      }
      return {
        ...current,
        lines: [...current.lines, { stationery_id: item.id, quantity: "1" }],
      };
    });
    setFormError("");
    setItemSearch("");
    requestAnimationFrame(() => itemSearchRef.current?.focus());
  }

  function updateLine(index, value) {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line, i) => (i === index ? { ...line, quantity: value } : line)),
    }));
  }

  function removeLine(index) {
    setForm((current) => ({
      ...current,
      lines: current.lines.filter((_, i) => i !== index),
    }));
  }

  function focusItemSearch() {
    itemSearchRef.current?.focus();
    itemSearchRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function submitForm(event) {
    event.preventDefault();
    setFormError("");
    if (!form.lines.length) {
      setFormError("Add at least one item to this request.");
      return;
    }
    if (!form.member_id && !form.taken_by.trim()) {
      setFormError("Choose a member or type a name.");
      return;
    }
    if (!form.taken_by.trim()) {
      setFormError("Tell us who is taking the stock.");
      return;
    }

    const payloadLines = [];
    for (const line of form.lines) {
      const item = items.find((entry) => String(entry.id) === String(line.stationery_id));
      const quantity = line.quantity === "" ? 0 : Number(line.quantity);
      if (!item) {
        setFormError("Pick a valid item for every line.");
        return;
      }
      if (!Number.isFinite(quantity) || quantity <= 0) {
        setFormError(`Quantity for ${item.name} must be greater than zero.`);
        return;
      }
      if (quantity > Number(item.available)) {
        setFormError(`Only ${item.available} of ${item.name} available in Stock In.`);
        return;
      }
      payloadLines.push({ stationery_id: Number(line.stationery_id), quantity });
    }

    setBusy(true);
    let takenAt = null;
    if (form.taken_at) {
      const parsed = new Date(form.taken_at);
      if (!Number.isNaN(parsed.getTime())) takenAt = parsed.toISOString();
    }
    try {
      await api.createStockOut({
        items: payloadLines,
        member_id: form.member_id,
        taken_by: form.taken_by.trim() || null,
        department: form.department.trim() || null,
        purpose: form.purpose.trim() || null,
        note: form.note.trim() || null,
        taken_at: takenAt,
      });
      const count = payloadLines.length;
      toast.success(
        isAdmin ? "Stock taken out" : "Request sent",
        isAdmin
          ? `${count} item${count === 1 ? "" : "s"} recorded.`
          : `${count} item${count === 1 ? "" : "s"} sent for admin approval.`
      );
      setModal(null);
      window.dispatchEvent(new Event("sm:refresh"));
      reload();
      reloadPending();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmUndo() {
    if (!undoTarget) return;
    setBusy(true);
    try {
      await api.deleteStockOut(undoTarget.id);
      toast.success(
        "Request removed",
        undoTarget.status === "approved"
          ? `${undoTarget.lines.length} item${undoTarget.lines.length === 1 ? "" : "s"} restored to Stock In.`
          : "The request was cancelled."
      );
      setUndoTarget(null);
      window.dispatchEvent(new Event("sm:refresh"));
      reload();
      reloadPending();
    } catch (err) {
      toast.error("Could not undo", err.message);
      setUndoTarget(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(group) {
    setBusy(true);
    try {
      await api.approveStockOut(group.id);
      toast.success(
        "Approved",
        `${group.lines.length} item${group.lines.length === 1 ? "" : "s"} taken out for ${group.taken_by}.`
      );
      window.dispatchEvent(new Event("sm:refresh"));
      reload();
      reloadPending();
    } catch (err) {
      toast.error("Could not approve", err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(group) {
    if (
      !window.confirm(
        `Reject this request (${group.lines.length} item${group.lines.length === 1 ? "" : "s"}) for ${group.taken_by}?`
      )
    )
      return;
    setBusy(true);
    try {
      await api.rejectStockOut(group.id);
      toast.success("Rejected", "The request was rejected.");
      window.dispatchEvent(new Event("sm:refresh"));
      reload();
      reloadPending();
    } catch (err) {
      toast.error("Could not reject", err.message);
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    if (!groups.length) {
      toast.info("Nothing to export", "Record a stock-out first.");
      return;
    }
    const header = [
      "Request",
      "Item",
      "Category",
      "Quantity",
      "Status",
      "Taken by",
      "Department",
      "Purpose",
      "Date",
      "Remaining in stock",
    ];
    const rows = [];
    groups.forEach((group) => {
      group.lines.forEach((line) => {
        rows.push([
          group.key,
          line.item_name,
          line.item_category,
          line.quantity,
          group.status,
          group.taken_by,
          group.department || "",
          group.purpose || "",
          group.taken_at || "",
          line.remaining,
        ]);
      });
    });
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-out-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Export ready", `${groups.length} requests exported to CSV.`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <PackageMinus size={12} /> Inventory · Stock Out register
          </span>
          <h1 className="page-title">Stock Out</h1>
          <p className="page-sub">
            Take stationery out of the cupboard — add every item to one request and Stock In
            balances update automatically.
          </p>
        </div>
        <div className="head-actions">
          <RefreshButton />
          <button className="btn btn-outline" onClick={() => setSuggestionOpen(true)}>
            <MessageSquare size={16} /> Suggestion
          </button>
          {isAdmin && (
            <Link to="/stock-in" className="btn btn-outline">
              <ArrowDownToLine size={16} /> Stock in
            </Link>
          )}
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} /> {isAdmin ? "Take out" : "Request stock"}
          </button>
        </div>
      </div>

      {isAdmin && pendingRequests > 0 && (
        <div
          className="card"
          style={{
            marginBottom: 16,
            background: "linear-gradient(135deg, rgba(245,158,11,0.12), rgba(239,68,68,0.08))",
            border: "1px solid rgba(245,158,11,0.4)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span className="stat-icon amber">
              <AlertTriangle size={18} />
            </span>
            <div style={{ flex: 1, minWidth: 200 }}>
              <strong style={{ display: "block", fontSize: 14 }}>
                {pendingRequests} pending stock-out request{pendingRequests === 1 ? "" : "s"} awaiting approval
              </strong>
              <span className="muted small">Review and approve or reject them below.</span>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => setStatusFilter("pending")}>
              View requests
            </button>
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <div className="card-title">My suggestions</div>
            <div className="card-sub">
              Share ideas or requests for the NGO workspace and track their status here.
            </div>
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => setSuggestionOpen(true)}>
            <Plus size={14} /> Add suggestion
          </button>
        </div>
        {mySuggestions.length === 0 ? (
          <div className="muted small" style={{ padding: 14 }}>
            No suggestions yet. Use “Add suggestion” to send one to the admin.
          </div>
        ) : (
          <div className="suggestion-list">
            {mySuggestions.slice(0, 5).map((row) => (
              <div className="suggestion-row" key={row.id}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{row.message}</strong>
                  <span className="muted small">{dateTime(row.created_at)}</span>
                  {row.admin_note && (
                    <div className="muted small">Admin note: {row.admin_note}</div>
                  )}
                </div>
                {suggestionBadge(row.status)}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mini-stats five">
        <div className="mini-stat">
          <span className="stat-icon">
            <PackageMinus size={17} />
          </span>
          <div>
            <strong>{num(summary.requests ?? groups.length)}</strong>
            <span>Requests</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon rose">
            <ArrowDownToLine size={17} />
          </span>
          <div>
            <strong>{num(summary.units_out)}</strong>
            <span>Units taken out</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon blue">
            <Users size={17} />
          </span>
          <div>
            <strong>{num(summary.people)}</strong>
            <span>People</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon green">
            <CheckCircle2 size={17} />
          </span>
          <div>
            <strong>{num(summary.remaining_units)}</strong>
            <span>Units still in stock</span>
          </div>
        </div>
        <div className="mini-stat">
          <span className="stat-icon amber">
            <AlertTriangle size={17} />
          </span>
          <div>
            <strong>{num(pendingRequests)}</strong>
            <span>Pending requests</span>
          </div>
        </div>
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 14 }}>
        {[
          { value: "all", label: "All requests" },
          { value: "pending", label: "Pending requests" },
          { value: "approved", label: "Approved" },
          { value: "rejected", label: "Rejected" },
        ].map((tab) => (
          <button
            key={tab.value}
            className={`tab${statusFilter === tab.value ? " active" : ""}`}
            onClick={() => setStatusFilter(tab.value)}
          >
            {tab.label}
            {tab.value === "pending" && pendingRequests > 0 && (
              <span className="tab-count">{pendingRequests}</span>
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
              placeholder="Search item, person, department or purpose…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <select className="select" value={itemFilter} onChange={(event) => setItemFilter(event.target.value)}>
            <option value="all">All items</option>
            {itemOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select className="select" value={memberFilter} onChange={(event) => setMemberFilter(event.target.value)}>
            <option value="all">All members</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <select className="select" value={sort} onChange={(event) => setSort(event.target.value)}>
            {SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button className="btn btn-outline btn-sm" onClick={exportCsv}>
            <Download size={14} /> Export
          </button>
          <span className="toolbar-count">
            {groups.length} request{groups.length === 1 ? "" : "s"}
          </span>
        </div>

        {loading ? (
          <LoadingRows rows={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<PackageMinus size={22} />}
            title={search ? "No matching requests" : "Nothing taken out yet"}
            message={
              search
                ? "Try a different search."
                : isAdmin
                ? "Take stationery out of the cupboard and it will be recorded here. Stock In balances update automatically."
                : "Submit a request to take stock out. It will be sent to the admin for approval."
            }
            action={
              <button className="btn btn-primary btn-sm" onClick={openCreate}>
                <Plus size={14} /> {isAdmin ? "Take out" : "Request stock"}
              </button>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Items</th>
                    <th className="num">Qty</th>
                    <th>Status</th>
                    <th>Taken by</th>
                    <th>Department</th>
                    <th>Purpose</th>
                    <th>Date</th>
                    <th className="actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((group) => (
                    <tr key={group.key}>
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
                      <td>
                        <strong>{group.taken_by}</strong>
                      </td>
                      <td className="muted small">{group.department || "—"}</td>
                      <td className="muted small">
                        {group.purpose || "—"}
                        {group.note && (
                          <span className="cell-sub truncate-note" title={group.note}>
                            {group.note}
                          </span>
                        )}
                      </td>
                      <td className="muted small">{formatDate(group.taken_at)}</td>
                      <td className="actions">
                        <button
                          className="btn-icon"
                          title="View full details"
                          onClick={() => setDetailGroup(group)}
                        >
                          <Eye size={15} />
                        </button>
                        {isAdmin && group.status === "pending" && (
                          <>
                            <button
                              className="btn-icon"
                              title="Approve"
                              onClick={() => handleApprove(group)}
                              style={{ color: "var(--success)" }}
                            >
                              <CheckCircle2 size={15} />
                            </button>
                            <button
                              className="btn-icon danger"
                              title="Reject"
                              onClick={() => handleReject(group)}
                            >
                              <XCircle size={15} />
                            </button>
                          </>
                        )}
                        {(isAdmin || group.status === "pending") && (
                          <button
                            className="btn-icon"
                            title="Undo / cancel"
                            onClick={() => setUndoTarget(group)}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="item-cards">
              {groups.map((group) => (
                <div className="item-card" key={group.key}>
                  <div className="item-card-top">
                    <div className="cell-item">
                      <span className="item-glyph">{initials(group.taken_by)}</span>
                      <div style={{ minWidth: 0 }}>
                        <strong>{group.taken_by}</strong>
                        <span>
                          {group.department || "No department"} · {formatDate(group.taken_at)}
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
                  {group.note && (
                    <div className="muted small" style={{ margin: "10px 0" }}>
                      Note: {group.note}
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
                      <span>Date</span>
                      <strong>{formatDate(group.taken_at)}</strong>
                    </div>
                  </div>

                  <div className="item-card-actions">
                    <button className="btn btn-outline btn-sm" onClick={() => setDetailGroup(group)}>
                      <Eye size={14} /> Details
                    </button>
                    {isAdmin && group.status === "pending" && (
                      <>
                        <button className="btn btn-primary btn-sm" onClick={() => handleApprove(group)}>
                          <CheckCircle2 size={14} /> Approve
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => handleReject(group)}>
                          <XCircle size={14} /> Reject
                        </button>
                      </>
                    )}
                    {(isAdmin || group.status === "pending") && (
                      <button
                        className="btn btn-ghost btn-sm"
                        style={{ color: "var(--danger)" }}
                        onClick={() => setUndoTarget(group)}
                      >
                        <Trash2 size={14} /> Undo
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal
        open={modal?.type === "create"}
        onClose={() => setModal(null)}
        title={isAdmin ? "Take stock out" : "Request stock"}
        subtitle="Fill the details once, then add every item you need. One approval covers the whole request."
        wide
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setModal(null)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-primary" type="submit" form="stockout-form" disabled={busy}>
              {busy ? "Saving…" : isAdmin ? "Take out" : "Submit request"}
            </button>
          </>
        }
      >
        <form id="stockout-form" className="form-grid" onSubmit={submitForm}>
          <div className="field span-2">
            <label>
              Items in this request *{" "}
              <span className="muted small">
                ({form.lines.length} item{form.lines.length === 1 ? "" : "s"} · {num(groupTotal({ lines: form.lines }))} units)
              </span>
            </label>
            <div className="form-lines">
              {form.lines.length === 0 ? (
                <div className="form-lines-empty">
                  No items yet — search below to add the first item.
                </div>
              ) : (
                form.lines.map((line, index) => {
                  const item = items.find((entry) => String(entry.id) === String(line.stationery_id));
                  return (
                    <div className="form-line" key={line.stationery_id}>
                      <span className="item-glyph">{initials(item?.name || "")}</span>
                      <div className="form-line-info">
                        <strong>{item?.name || "Item"}</strong>
                        <span>
                          {item?.category || "General"} · {item?.available ?? "—"} available
                        </span>
                      </div>
                      <input
                        className="input form-line-qty"
                        type="number"
                        min="1"
                        step="any"
                        aria-label={`Quantity for ${item?.name || "item"}`}
                        value={line.quantity}
                        onChange={(event) => updateLine(index, event.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-icon danger"
                        title="Remove item"
                        onClick={() => removeLine(index)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            <div className="form-lines-foot">
              <span className="hint">
                Add as many items as you need — they are sent as one request.
              </span>
              <button type="button" className="btn btn-outline btn-sm" onClick={focusItemSearch}>
                <Plus size={14} /> Add another item
              </button>
            </div>
          </div>

          <div className="field span-2">
            <label>Search item to add</label>
            <div className="item-picker">
              <div className="item-picker-search">
                <Search size={15} />
                <input
                  ref={itemSearchRef}
                  className="input"
                  placeholder="Type to search stock-in items..."
                  value={itemSearch}
                  onChange={(event) => setItemSearch(event.target.value)}
                />
              </div>
              <div className="item-picker-list">
                {filteredItems.length === 0 ? (
                  <div className="item-picker-empty">No matching items. Try a different search.</div>
                ) : (
                  filteredItems.map((item) => {
                    const added = selectedLineIds.has(String(item.id));
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`item-picker-row${added ? " selected" : ""}`}
                        onClick={() => addLine(item)}
                        disabled={added}
                      >
                        <span className="item-picker-glyph">{initials(item.name)}</span>
                        <span className="item-picker-copy">
                          <strong>{item.name}</strong>
                          <em>{item.category}</em>
                        </span>
                        <span className="item-picker-qty">
                          <strong>{item.available}</strong>
                          <em>available</em>
                        </span>
                        {added ? (
                          <span className="req-added">Added</span>
                        ) : (
                          <Plus size={16} className="item-picker-check" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="so-member">Member *</label>
            <select
              id="so-member"
              className="select"
              value={form.member_id || ""}
              onChange={(event) => {
                const id = event.target.value;
                updateField("member_id", id ? Number(id) : null);
                const m = members.find((x) => String(x.id) === String(id));
                if (m) updateField("taken_by", m.name);
              }}
            >
              <option value="">Choose a member...</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.department ? ` - ${m.department}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="so-taken-by">Or type a name</label>
            <input
              id="so-taken-by"
              className="input"
              placeholder="Person or team"
              value={form.taken_by}
              onChange={(event) => {
                updateField("taken_by", event.target.value);
                updateField("member_id", null);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="so-department">Department</label>
            <input
              id="so-department"
              className="input"
              placeholder="e.g. Admin"
              value={form.department}
              onChange={(event) => updateField("department", event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="so-purpose">Purpose</label>
            <input
              id="so-purpose"
              className="input"
              placeholder="What it is for"
              value={form.purpose}
              onChange={(event) => updateField("purpose", event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="so-date">Date</label>
            <input
              id="so-date"
              className="input"
              type="date"
              value={form.taken_at ? form.taken_at.slice(0, 10) : ""}
              onChange={(event) => {
                const date = event.target.value;
                const time = form.taken_at && form.taken_at.includes("T") ? form.taken_at.slice(11, 16) : "09:00";
                updateField("taken_at", date ? `${date}T${time}` : "");
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="so-time">Time</label>
            <div style={{ position: "relative" }}>
              <Clock
                size={15}
                style={{ position: "absolute", left: 12, top: 12, color: "var(--muted)" }}
              />
              <input
                id="so-time"
                className="input"
                type="time"
                style={{ paddingLeft: 34 }}
                value={form.taken_at && form.taken_at.includes("T") ? form.taken_at.slice(11, 16) : ""}
                onChange={(event) => {
                  const time = event.target.value;
                  const date = form.taken_at ? form.taken_at.slice(0, 10) : todayISO();
                  updateField("taken_at", time ? `${date}T${time}` : date);
                }}
              />
            </div>
          </div>
          <div className="field span-2">
            <label htmlFor="so-note">Note</label>
            <textarea
              id="so-note"
              className="textarea"
              placeholder="Optional note…"
              value={form.note}
              onChange={(event) => updateField("note", event.target.value)}
            />
          </div>
          {formError && <div className="form-error span-2">{formError}</div>}
        </form>
      </Modal>

      <Modal
        open={Boolean(detailGroup)}
        onClose={() => setDetailGroup(null)}
        title="Stock-out details"
        subtitle={
          detailGroup
            ? `${detailGroup.lines.length} item(s) · ${detailGroup.status}`
            : ""
        }
        wide
        footer={
          <button className="btn btn-outline" onClick={() => setDetailGroup(null)}>
            Close
          </button>
        }
      >
        {detailGroup && (
          <div className="detail-grid">
            <div className="detail-row">
              <span>Taken by</span><strong>{detailGroup.taken_by}</strong>
            </div>
            <div className="detail-row">
              <span>Member</span><strong>{detailGroup.member_name || "—"}</strong>
            </div>
            <div className="detail-row">
              <span>Department</span><strong>{detailGroup.department || "—"}</strong>
            </div>
            <div className="detail-row">
              <span>Purpose</span><strong>{detailGroup.purpose || "—"}</strong>
            </div>
            <div className="detail-row">
              <span>Date &amp; time</span><strong>{dateTime(detailGroup.taken_at)}</strong>
            </div>
            <div className="detail-row">
              <span>Status</span><StatusBadge status={detailGroup.status} />
            </div>
            <div className="detail-row">
              <span>Raised by</span><strong>{detailGroup.created_by || "—"}</strong>
            </div>
            <div className="detail-row">
              <span>Approved by</span><strong>{detailGroup.approved_by || "—"}</strong>
            </div>
            <div className="detail-row">
              <span>Approved at</span>
              <strong>{detailGroup.approved_at ? dateTime(detailGroup.approved_at) : "—"}</strong>
            </div>
            <div className="detail-row span-2">
              <span>Note</span>
              <strong style={{ whiteSpace: "pre-wrap" }}>{detailGroup.note || "—"}</strong>
            </div>
            <div className="detail-lines span-2">
              <div className="detail-label">Items</div>
              {detailGroup.lines.map((line) => (
                <div className="detail-line" key={line.id}>
                  <span className="item-glyph">{initials(line.item_name)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong>{line.item_name}</strong>
                    <span className="muted small">{line.item_category}</span>
                  </div>
                  <span className="num strong">×{num(line.quantity)}</span>
                  <span className="muted small">{num(line.remaining)} left in stock</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={suggestionOpen}
        onClose={() => setSuggestionOpen(false)}
        title="Add a suggestion"
        subtitle="Tell us what the NGO workspace needs. Only admins can review and reply."
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setSuggestionOpen(false)} disabled={suggestionBusy}>
              Cancel
            </button>
            <button className="btn btn-primary" type="submit" form="suggestion-form" disabled={suggestionBusy}>
              {suggestionBusy ? "Sending..." : "Send suggestion"}
            </button>
          </>
        }
      >
        <form id="suggestion-form" className="form-grid" onSubmit={submitSuggestion}>
          <div className="field span-2">
            <label htmlFor="suggestion-message">Your suggestion *</label>
            <textarea
              id="suggestion-message"
              className="textarea"
              rows={5}
              placeholder="What would you like us to do or improve?"
              value={suggestionText}
              onChange={(event) => setSuggestionText(event.target.value)}
              autoFocus
            />
          </div>
          {suggestionError && <div className="form-error span-2">{suggestionError}</div>}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(undoTarget)}
        title={undoTarget?.status === "approved" ? "Undo this request?" : "Cancel this request?"}
        message={
          undoTarget
            ? undoTarget.status === "approved"
              ? `${undoTarget.lines.length} item${undoTarget.lines.length === 1 ? "" : "s"} from this request will be added back to Stock In.`
              : "The pending request will be removed. No stock has been deducted yet."
            : ""
        }
        confirmLabel={undoTarget?.status === "approved" ? "Undo" : "Cancel request"}
        danger
        busy={busy}
        onClose={() => setUndoTarget(null)}
        onConfirm={confirmUndo}
      />
    </>
  );
}
