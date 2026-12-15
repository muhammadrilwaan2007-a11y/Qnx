import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitBranch } from 'lucide-react';
import { useIncidentStore } from '../stores/incidentStore';
import { useExecutionStore } from '../stores/executionStore';
import { CausalityGraph, type CausalityNode } from '../components/visualization/CausalityGraph';
import { EmptyState } from '../components/common/EmptyState';

export const CausalityMap: React.FC = () => {
  const navigate = useNavigate();
  const { incidents, selectedIncidentId, selectIncident } = useIncidentStore();
  const { tasks } = useExecutionStore();
  const [selectedNode, setSelectedNode] = useState<CausalityNode | null>(null);

  const incident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null,
    [incidents, selectedIncidentId]
  );

  if (!incident) {
    return (
      <div className="p-6">
        <EmptyState
          icon={GitBranch}
          title="No Incident Available for Causality Mapping"
          description="Capture a fault in the Fault Injection Lab or select an incident from the Memory Vault."
          actionLabel="Open Fault Lab"
          onAction={() => navigate('/laboratory')}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto">
      <div className="border border-hairline bg-slatebase/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="tv-label">FORENSIC DEPENDENCY GRAPH</span>
          <h1 className="font-display text-base font-semibold text-ivory">
            Causality Map · Incident {incident.id}
          </h1>
        </div>
        <select
          aria-label="Select incident for causality map"
          value={incident.id}
          onChange={(e) => {
            selectIncident(e.target.value);
            setSelectedNode(null);
          }}
          className="bg-obsidian border border-hairline px-2.5 py-1 text-xs font-mono text-ivory"
        >
          {incidents.map((inc) => (
            <option key={inc.id} value={inc.id}>
              {inc.id} · {inc.faultType.replace('_', ' ')} (
              {inc.overrunUs !== null ? `+${inc.overrunUs} µs` : 'TIMEOUT'})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8">
          <CausalityGraph
            incident={incident}
            tasks={tasks}
            selectedNodeId={selectedNode?.id ?? null}
            onSelectNode={setSelectedNode}
          />
        </div>

        <div className="lg:col-span-4 border border-hairline bg-slatebase/80 p-4 space-y-4">
          <div className="border-b border-hairline pb-2">
            <span className="tv-label">FORENSIC INVESTIGATION PANEL</span>
          </div>

          {selectedNode ? (
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-mono text-[10px] text-burnt uppercase">
                  {selectedNode.kind} NODE
                </div>
                <div className="font-display text-sm font-semibold text-ivory mt-0.5">
                  {selectedNode.label}
                </div>
              </div>
              <p className="text-stone leading-relaxed">{selectedNode.description}</p>
              {selectedNode.timingInfo && (
                <div className="p-2 border border-hairline bg-obsidian font-mono text-[11px] text-ivory">
                  {selectedNode.timingInfo}
                </div>
              )}
              <div>
                <div className="tv-label mb-1">SUPPORTING EVENT IDS</div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  {selectedNode.supportingEventIds.map((eid) => (
                    <span
                      key={eid}
                      className="px-1.5 py-0.5 border border-hairline bg-obsidian text-ivory"
                    >
                      {eid}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-stone font-mono">
              Click any node in the Causality Map to inspect supporting event evidence and timing facts.
            </p>
          )}

          <div className="border-t border-hairline pt-3 space-y-2">
            <div className="tv-label">OBSERVED FACTS</div>
            <ul className="space-y-1.5 text-[11px] text-ivory list-disc pl-4">
              {(incident.observedFacts ?? []).map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>

          <div className="border-t border-hairline pt-3 space-y-1.5">
            <div className="tv-label text-amber">SUSPECTED CAUSE (INFERRED)</div>
            <p className="text-[11px] text-stone leading-relaxed">
              {incident.suspectedCause}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
