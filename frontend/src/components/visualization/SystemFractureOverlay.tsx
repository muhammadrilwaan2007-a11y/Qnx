import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertOctagon, ArrowRight, FileText, History, X } from 'lucide-react';
import type { Incident } from '../../types';
import { useIncidentStore } from '../../stores/incidentStore';

interface SystemFractureOverlayProps {
  incident: Incident | null;
  onDismiss: () => void;
}

export const SystemFractureOverlay: React.FC<SystemFractureOverlayProps> = ({
  incident,
  onDismiss,
}) => {
  const navigate = useNavigate();
  const selectIncident = useIncidentStore((s) => s.selectIncident);

  return (
    <AnimatePresence>
      {incident && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[94vw] max-w-xl border border-critical/70 bg-elevated/95 backdrop-blur-md p-4 shadow-2xl"
          role="alertdialog"
          aria-label="Temporal Anomaly Detected"
        >
          <div className="flex items-start justify-between gap-3 border-b border-hairline pb-2.5">
            <div className="flex items-center gap-2.5">
              <AlertOctagon className="w-4 h-4 text-critical shrink-0" />
              <div>
                <div className="font-mono text-[10px] tracking-[0.16em] text-critical uppercase">
                  TEMPORAL ANOMALY DETECTED — SNAPSHOT FROZEN
                </div>
                <div className="font-display text-sm font-semibold text-ivory">
                  Incident {incident.id} · {incident.affectedTaskId}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss anomaly overlay"
              className="p-1 text-stone hover:text-ivory transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3 py-3 font-mono text-xs border-b border-hairline">
            <div>
              <div className="text-[10px] text-muted uppercase">Expected Deadline</div>
              <div className="text-ivory font-medium">{incident.expectedDeadlineUs} µs</div>
            </div>
            <div>
              <div className="text-[10px] text-muted uppercase">Actual Completion</div>
              <div className="text-ivory font-medium">
                {incident.actualCompletionUs !== null ? `${incident.actualCompletionUs} µs` : 'UNFINISHED'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted uppercase">Deadline Overrun</div>
              <div className="text-critical font-semibold">
                {incident.overrunUs !== null ? `+${incident.overrunUs} µs` : 'TIMEOUT'}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-stone py-2 leading-relaxed">
            {incident.suspectedCause}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                selectIncident(incident.id);
                onDismiss();
                navigate(`/vault/${incident.id}`);
              }}
              className="px-3 py-1.5 bg-burnt text-obsidian font-mono text-[11px] font-medium uppercase tracking-wider inline-flex items-center gap-1.5 hover:bg-burnt/90 transition-colors"
            >
              Investigate Incident
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                selectIncident(incident.id);
                onDismiss();
                navigate('/replay');
              }}
              className="px-3 py-1.5 border border-hairline bg-slatebase text-ivory font-mono text-[11px] uppercase tracking-wider inline-flex items-center gap-1.5 hover:border-stone transition-colors"
            >
              <History className="w-3 h-3" />
              Replay Execution
            </button>
            <button
              type="button"
              onClick={() => {
                selectIncident(incident.id);
                onDismiss();
                navigate(`/reports/${incident.id}`);
              }}
              className="px-3 py-1.5 border border-hairline bg-slatebase text-ivory font-mono text-[11px] uppercase tracking-wider inline-flex items-center gap-1.5 hover:border-stone transition-colors"
            >
              <FileText className="w-3 h-3" />
              View Evidence
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="ml-auto px-2.5 py-1.5 text-[11px] font-mono text-stone hover:text-ivory uppercase"
            >
              Dismiss
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
