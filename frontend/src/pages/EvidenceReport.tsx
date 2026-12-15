import React, { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, Download, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { useIncidentStore } from '../stores/incidentStore';
import { useSystemStore } from '../stores/systemStore';
import { incidentService } from '../services/incidentService';
import { TimeVaultLogo } from '../components/branding/TimeVaultLogo';
import { EmptyState } from '../components/common/EmptyState';
import { formatIsoTimestamp } from '../utils/formatters';

export const EvidenceReport: React.FC = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  const navigate = useNavigate();
  const { incidents } = useIncidentStore();
  const { targetId, osVersion, backendOnline } = useSystemStore();

  const incident = useMemo(
    () => incidents.find((i) => i.id === incidentId) ?? null,
    [incidents, incidentId]
  );

  if (!incident) {
    return (
      <div className="p-6">
        <EmptyState
          icon={Archive}
          title="Report Unavailable"
          description={`No incident record found for ${incidentId ?? ''}.`}
          actionLabel="Open Memory Vault"
          onAction={() => navigate('/vault')}
        />
      </div>
    );
  }

  const handleDownloadJson = async () => {
    try {
      let payload: unknown = {
        generatedAt: new Date().toISOString(),
        targetId,
        osVersion,
        incident,
      };
      if (backendOnline) {
        try {
          payload = await incidentService.exportIncident(incident.id, 'json');
        } catch {
          // fallback to client export payload
        }
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${incident.id}-report.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${incident.id}-report.json`);
    } catch {
      toast.error('Failed to export JSON report.');
    }
  };

  const handleDownloadCsv = async () => {
    try {
      let csv: string | null = null;
      if (backendOnline) {
        try {
          const serverCsv = await incidentService.exportIncident(incident.id, 'csv');
          if (typeof serverCsv === 'string') {
            csv = serverCsv;
          }
        } catch {
          // fallback below
        }
      }
      if (!csv) {
        const header = [
          'event_id',
          'task_id',
          'timestamp_us',
          'type',
          'duration_us',
          'priority',
          'resource_id',
          'channel_id',
          'source',
        ].join(',');

        const rows = incident.events.map((e) =>
          [
            e.id,
            e.taskId,
            e.timestampUs,
            e.type,
            e.durationUs ?? '',
            e.priority,
            e.resourceId ?? '',
            e.channelId ?? '',
            e.source,
          ].join(',')
        );
        csv = [header, ...rows].join('\n');
      }
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${incident.id}-events.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${incident.id}-events.csv`);
    } catch {
      toast.error('Failed to export CSV report.');
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-4">
      {/* Action Bar (Hidden in Print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border border-hairline bg-slatebase/80 px-4 py-3">
        <button
          type="button"
          onClick={() => navigate(`/vault/${incident.id}`)}
          className="text-xs font-mono text-stone hover:text-ivory"
        >
          ← Back to Investigation
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadJson}
            className="px-3 py-1.5 border border-hairline bg-obsidian text-xs font-mono text-ivory hover:border-stone inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Download JSON
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="px-3 py-1.5 border border-hairline bg-obsidian text-xs font-mono text-ivory hover:border-stone inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 bg-burnt text-obsidian text-xs font-mono font-medium inline-flex items-center gap-1.5 hover:bg-burnt/90"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Printable Engineering Document */}
      <article className="print-report border border-hairline bg-slatebase p-6 md:p-8 space-y-6">
        <header className="border-b border-hairline pb-4 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <TimeVaultLogo variant="wordmark" size="md" />
            <div className="font-mono text-[11px] text-stone">
              ENGINEERING INCIDENT EVIDENCE DOCUMENT
            </div>
          </div>
          <div className="text-right font-mono text-xs space-y-0.5">
            <div className="text-ivory font-semibold">INCIDENT {incident.id}</div>
            <div className="text-stone">Target: {targetId}</div>
            <div className="text-stone">{osVersion}</div>
            <div className="text-muted">Source: {incident.source.toUpperCase()}</div>
            <div className="text-muted">
              Generated: {formatIsoTimestamp(new Date().toISOString())}
            </div>
          </div>
        </header>

        <section className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono text-xs border-b border-hairline pb-4">
          <div>
            <div className="text-[10px] text-muted uppercase">Affected Task</div>
            <div className="text-ivory font-semibold mt-0.5">{incident.affectedTaskId}</div>
          </div>
          <div>
            <div className="text-[10px] text-muted uppercase">Expected Deadline</div>
            <div className="text-ivory font-semibold mt-0.5">{incident.expectedDeadlineUs} µs</div>
          </div>
          <div>
            <div className="text-[10px] text-muted uppercase">Actual Completion</div>
            <div className="text-ivory font-semibold mt-0.5">
              {incident.actualCompletionUs !== null ? `${incident.actualCompletionUs} µs` : 'UNFINISHED'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-muted uppercase">Measured Overrun</div>
            <div className="text-critical font-semibold mt-0.5">
              {incident.overrunUs !== null ? `+${incident.overrunUs} µs` : 'TIMEOUT'}
            </div>
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ivory">
            Observed Facts (Directly Supported by Trace)
          </h2>
          <ul className="list-disc pl-5 space-y-1 text-xs text-stone">
            {(incident.observedFacts ?? []).map((fact, idx) => (
              <li key={idx}>{fact}</li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ivory">
            Suspected Cause (Rule-Based Interpretation)
          </h2>
          <p className="text-xs text-stone leading-relaxed">{incident.suspectedCause}</p>
        </section>

        <section className="space-y-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ivory">
            Recorded Execution Events ({incident.events.length})
          </h2>
          <div className="overflow-x-auto border border-hairline">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="bg-obsidian border-b border-hairline text-muted">
                <tr>
                  <th className="px-2.5 py-1.5">Event ID</th>
                  <th className="px-2.5 py-1.5">Timestamp</th>
                  <th className="px-2.5 py-1.5">Task</th>
                  <th className="px-2.5 py-1.5">Type</th>
                  <th className="px-2.5 py-1.5">Duration</th>
                  <th className="px-2.5 py-1.5">Resource / IPC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline/50">
                {incident.events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-2.5 py-1.5 text-ivory">{ev.id}</td>
                    <td className="px-2.5 py-1.5 text-stone">{ev.timestampUs} µs</td>
                    <td className="px-2.5 py-1.5 text-ivory">{ev.taskId}</td>
                    <td className="px-2.5 py-1.5 text-burnt">{ev.type}</td>
                    <td className="px-2.5 py-1.5 text-stone">
                      {ev.durationUs !== undefined ? `${ev.durationUs} µs` : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-stone">
                      {ev.resourceId || ev.channelId || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {incident.notes && (
          <section className="space-y-1.5 border-t border-hairline pt-4">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ivory">
              Investigation Notes
            </h2>
            <p className="text-xs font-mono text-stone whitespace-pre-wrap">
              {incident.notes}
            </p>
          </section>
        )}
      </article>
    </div>
  );
};
