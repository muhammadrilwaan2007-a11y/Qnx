import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  CheckCircle2,
  Download,
  History,
  LayoutGrid,
  List,
  Search,
  SplitSquareHorizontal,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useIncidentStore } from '../stores/incidentStore';
import { useSystemStore } from '../stores/systemStore';
import { incidentService } from '../services/incidentService';
import { EmptyState } from '../components/common/EmptyState';
import { formatIsoTimestamp } from '../utils/formatters';
import { isLiveQnxSource, type Incident } from '../types';

const RadialSignature: React.FC<{ incident: Incident }> = ({ incident }) => {
  const r = 20;
  const total = Math.max(1, incident.events.length);
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true" className="shrink-0">
      <circle cx="26" cy="26" r={r} fill="#0B0C0E" stroke="#292C2E" strokeWidth="1" />
      {incident.events.slice(0, 12).map((ev, idx) => {
        const angle = ((idx / Math.min(12, total)) * 360 - 90) * (Math.PI / 180);
        const len = ev.type === 'DEADLINE_VIOLATION' ? 18 : ev.type === 'TASK_BLOCKED' ? 14 : 9;
        const x2 = 26 + len * Math.cos(angle);
        const y2 = 26 + len * Math.sin(angle);
        const color =
          ev.type === 'DEADLINE_VIOLATION'
            ? '#FF493D'
            : ev.type === 'TASK_BLOCKED'
              ? '#F56835'
              : '#B6C8A7';
        return (
          <line
            key={ev.id}
            x1="26"
            y1="26"
            x2={x2}
            y2={y2}
            stroke={color}
            strokeWidth="1.4"
          />
        );
      })}
      <circle cx="26" cy="26" r="2.5" fill="#F56835" />
    </svg>
  );
};

export const MemoryVault: React.FC = () => {
  const navigate = useNavigate();
  const {
    incidents,
    selectIncident,
    updateInvestigationStatus,
    upsertIncident,
    deleteDemoIncident,
  } = useIncidentStore();
  const backendOnline = useSystemStore((s) => s.backendOnline);

  const [query, setQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'overrun'>('newest');
  const [viewMode, setViewMode] = useState<'capsules' | 'list'>('capsules');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return incidents
      .filter((inc) =>
        q
          ? inc.id.toLowerCase().includes(q) ||
            inc.affectedTaskId.toLowerCase().includes(q) ||
            inc.faultType.toLowerCase().includes(q) ||
            inc.notes.toLowerCase().includes(q)
          : true
      )
      .filter((inc) => (severityFilter === 'ALL' ? true : inc.severity === severityFilter))
      .filter((inc) => (categoryFilter === 'ALL' ? true : inc.faultType === categoryFilter))
      .filter((inc) =>
        statusFilter === 'ALL' ? true : inc.investigationStatus === statusFilter
      )
      .sort((a, b) => {
        if (sortBy === 'overrun') return (b.overrunUs ?? 0) - (a.overrunUs ?? 0);
        return new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime();
      });
  }, [incidents, query, severityFilter, categoryFilter, statusFilter, sortBy]);

  const exportJson = async (inc: Incident) => {
    let data: unknown = inc;
    if (backendOnline) {
      try {
        data = await incidentService.exportIncident(inc.id, 'json');
      } catch {
        data = inc;
      }
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inc.id}-evidence.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${inc.id}-evidence.json`);
  };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1500px] mx-auto">
      <div className="border border-hairline bg-slatebase/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="tv-label">MEMORY VAULT // EVIDENCE ARCHIVE</span>
          <h1 className="font-display text-lg font-semibold text-ivory">
            Captured Incident Capsules ({filtered.length})
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('capsules')}
            aria-label="Capsule view"
            className={`p-1.5 border ${
              viewMode === 'capsules'
                ? 'border-burnt bg-burnt/15 text-ivory'
                : 'border-hairline bg-obsidian text-stone'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-label="List view"
            className={`p-1.5 border ${
              viewMode === 'list'
                ? 'border-burnt bg-burnt/15 text-ivory'
                : 'border-hairline bg-obsidian text-stone'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
        <div className="flex items-center gap-2 border border-hairline bg-slatebase px-2.5 py-1.5">
          <Search className="w-3.5 h-3.5 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ID, task, notes..."
            className="w-full bg-transparent text-xs font-mono text-ivory placeholder:text-muted focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="bg-slatebase border border-hairline px-2.5 py-1.5 text-xs font-mono text-ivory"
        >
          <option value="ALL">ALL SEVERITIES</option>
          <option value="critical">CRITICAL</option>
          <option value="high">HIGH</option>
          <option value="medium">MEDIUM</option>
          <option value="low">LOW</option>
        </select>
        <select
          aria-label="Filter by fault category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="bg-slatebase border border-hairline px-2.5 py-1.5 text-xs font-mono text-ivory"
        >
          <option value="ALL">ALL CATEGORIES</option>
          <option value="priority_inversion">PRIORITY INVERSION</option>
          <option value="cpu_overload">CPU OVERLOAD</option>
          <option value="ipc_timeout">IPC TIMEOUT</option>
          <option value="execution_delay">EXECUTION DELAY</option>
        </select>
        <select
          aria-label="Filter by investigation status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-slatebase border border-hairline px-2.5 py-1.5 text-xs font-mono text-ivory"
        >
          <option value="ALL">ALL STATUSES</option>
          <option value="open">OPEN</option>
          <option value="investigating">INVESTIGATING</option>
          <option value="reviewed">REVIEWED</option>
          <option value="resolved">RESOLVED</option>
        </select>
        <select
          aria-label="Sort incidents"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'newest' | 'overrun')}
          className="bg-slatebase border border-hairline px-2.5 py-1.5 text-xs font-mono text-ivory"
        >
          <option value="newest">SORT: NEWEST FIRST</option>
          <option value="overrun">SORT: LARGEST OVERRUN</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Archive}
          title="No Incidents Recorded"
          description="No incident capsules match your filters. Inject a fault in the Fault Injection Lab to capture a temporal snapshot."
          actionLabel="Open Fault Lab"
          onAction={() => navigate('/laboratory')}
        />
      ) : viewMode === 'capsules' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((inc) => (
            <article
              key={inc.id}
              className="border border-hairline bg-slatebase/80 hover:border-burnt/70 transition-colors p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RadialSignature incident={inc} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ivory">
                        {inc.id}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-mono uppercase border ${
                          inc.severity === 'critical'
                            ? 'border-critical/60 text-critical bg-critical/10'
                            : 'border-amber/50 text-amber bg-amber/10'
                        }`}
                      >
                        {inc.severity}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-burnt uppercase mt-0.5">
                      {inc.faultType.replace('_', ' ')}
                    </div>
                    <div className="font-mono text-[10px] text-muted truncate">
                      {formatIsoTimestamp(inc.capturedAt)}
                    </div>
                  </div>
                </div>

                <div className="text-right font-mono shrink-0">
                  <div className="text-[10px] text-muted">OVERRUN</div>
                  <div className="text-sm font-semibold text-critical">
                    {inc.overrunUs !== null ? `+${inc.overrunUs} µs` : 'TIMEOUT'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2 border-y border-hairline/70 font-mono text-[10px]">
                <div>
                  <span className="text-muted block">TASK</span>
                  <span className="text-ivory">{inc.affectedTaskId}</span>
                </div>
                <div>
                  <span className="text-muted block">STATUS</span>
                  <span className="text-sage uppercase">{inc.investigationStatus}</span>
                </div>
                <div>
                  <span className="text-muted block">SOURCE</span>
                  <span className="text-stone uppercase">{inc.source}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    selectIncident(inc.id);
                    navigate(`/vault/${inc.id}`);
                  }}
                  className="px-2.5 py-1 bg-burnt text-obsidian font-mono text-[10px] font-medium uppercase hover:bg-burnt/90"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectIncident(inc.id);
                    navigate('/replay');
                  }}
                  className="px-2 py-1 border border-hairline bg-obsidian text-stone hover:text-ivory font-mono text-[10px] inline-flex items-center gap-1"
                >
                  <History className="w-3 h-3" />
                  Replay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectIncident(inc.id);
                    navigate('/compare');
                  }}
                  className="px-2 py-1 border border-hairline bg-obsidian text-stone hover:text-ivory font-mono text-[10px] inline-flex items-center gap-1"
                >
                  <SplitSquareHorizontal className="w-3 h-3" />
                  Compare
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    updateInvestigationStatus(inc.id, 'reviewed');
                    if (backendOnline) {
                      try {
                        const updated = await incidentService.updateIncident(inc.id, {
                          investigationStatus: 'reviewed',
                        });
                        upsertIncident(updated);
                      } catch {
                        // ignore non-fatal sync error
                      }
                    }
                    toast.success(`${inc.id} marked as reviewed`);
                  }}
                  title="Mark Reviewed"
                  aria-label={`Mark ${inc.id} reviewed`}
                  className="p-1 border border-hairline bg-obsidian text-stone hover:text-sage"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => exportJson(inc)}
                  title="Export JSON"
                  aria-label={`Export ${inc.id} JSON`}
                  className="p-1 border border-hairline bg-obsidian text-stone hover:text-ivory"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {!isLiveQnxSource(inc.source) && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(inc.id)}
                    title="Delete Demo Incident"
                    aria-label={`Delete ${inc.id}`}
                    className="ml-auto p-1 border border-hairline bg-obsidian text-stone hover:text-critical"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {confirmDeleteId === inc.id && (
                <div className="p-2 border border-critical/50 bg-critical/10 flex items-center justify-between text-[11px] font-mono">
                  <span className="text-ivory">Delete demo {inc.id}?</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        if (backendOnline) {
                          try {
                            await incidentService.deleteIncident(inc.id);
                          } catch {
                            toast.error('Backend refused delete');
                            return;
                          }
                        }
                        deleteDemoIncident(inc.id);
                        setConfirmDeleteId(null);
                        toast.info(`Deleted demo incident ${inc.id}`);
                      }}
                      className="px-2 py-0.5 bg-critical text-obsidian font-medium"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-0.5 border border-hairline text-stone"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="border border-hairline bg-slatebase/80 divide-y divide-hairline font-mono text-xs">
          {filtered.map((inc) => (
            <div
              key={inc.id}
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-elevated/60"
            >
              <div className="flex items-center gap-3">
                <span className="text-ivory font-semibold">{inc.id}</span>
                <span className="text-burnt uppercase">{inc.faultType.replace('_', ' ')}</span>
                <span className="text-stone">{inc.affectedTaskId}</span>
                <span className="text-critical">+{inc.overrunUs} µs</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-sage uppercase">
                  {inc.investigationStatus}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    selectIncident(inc.id);
                    navigate(`/vault/${inc.id}`);
                  }}
                  className="px-2.5 py-1 bg-burnt text-obsidian text-[10px] uppercase"
                >
                  Investigate
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
