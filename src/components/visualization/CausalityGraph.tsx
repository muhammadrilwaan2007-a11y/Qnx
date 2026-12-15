import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Maximize2, RotateCcw } from 'lucide-react';
import type { Incident, Task } from '../../types';

export interface CausalityNode extends d3.SimulationNodeDatum {
  id: string;
  label: string;
  kind: 'task' | 'resource' | 'ipc' | 'event' | 'failure';
  description: string;
  supportingEventIds: string[];
  timingInfo?: string;
}

export interface CausalityLink extends d3.SimulationLinkDatum<CausalityNode> {
  id: string;
  relation: 'observed' | 'inferred';
  label: string;
}

interface CausalityGraphProps {
  incident: Incident;
  tasks: Task[];
  onSelectNode: (node: CausalityNode | null) => void;
  selectedNodeId: string | null;
}

export const CausalityGraph: React.FC<CausalityGraphProps> = ({
  incident,
  tasks,
  onSelectNode,
  selectedNodeId,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [relationFilter, setRelationFilter] = useState<'all' | 'observed' | 'inferred'>('all');
  const [resetTick, setResetTick] = useState(0);

  const { nodes, links } = useMemo(() => {
    const nodeMap = new Map<string, CausalityNode>();
    const linkList: CausalityLink[] = [];

    const taskIds = Array.from(new Set(incident.events.map((e) => e.taskId)));
    for (const tid of taskIds) {
      const t = tasks.find((x) => x.id === tid);
      nodeMap.set(tid, {
        id: tid,
        label: t ? `${t.name} (${tid})` : tid,
        kind: 'task',
        description: t?.description || `QNX task ${tid}`,
        supportingEventIds: incident.events.filter((e) => e.taskId === tid).map((e) => e.id),
        timingInfo: t ? `Priority P${t.priority} · Deadline ${t.deadlineUs} µs` : undefined,
      });
    }

    for (const ev of incident.events) {
      if (ev.resourceId && !nodeMap.has(ev.resourceId)) {
        nodeMap.set(ev.resourceId, {
          id: ev.resourceId,
          label: ev.resourceId,
          kind: 'resource',
          description: `Shared synchronization mutex ${ev.resourceId}`,
          supportingEventIds: incident.events
            .filter((e) => e.resourceId === ev.resourceId)
            .map((e) => e.id),
        });
      }
      if (ev.channelId && !nodeMap.has(ev.channelId)) {
        nodeMap.set(ev.channelId, {
          id: ev.channelId,
          label: ev.channelId,
          kind: 'ipc',
          description: `QNX synchronous IPC channel ${ev.channelId}`,
          supportingEventIds: incident.events
            .filter((e) => e.channelId === ev.channelId)
            .map((e) => e.id),
        });
      }

      if (ev.type === 'DEADLINE_VIOLATION') {
        nodeMap.set(ev.id, {
          id: ev.id,
          label: `VIOLATION +${incident.overrunUs} µs`,
          kind: 'failure',
          description: ev.detail || 'Recorded deadline overrun event',
          supportingEventIds: [ev.id, ...ev.relatedEventIds],
          timingInfo: `Timestamp ${ev.timestampUs} µs`,
        });
        linkList.push({
          id: `lnk-${ev.taskId}-${ev.id}`,
          source: ev.taskId,
          target: ev.id,
          relation: 'observed',
          label: 'EXCEEDED DEADLINE',
        });
      }

      if (ev.type === 'MUTEX_ACQUIRE' && ev.resourceId) {
        linkList.push({
          id: `lnk-acq-${ev.id}`,
          source: ev.taskId,
          target: ev.resourceId,
          relation: 'observed',
          label: 'ACQUIRED',
        });
      }

      if (ev.type === 'TASK_BLOCKED' && ev.resourceId) {
        linkList.push({
          id: `lnk-blk-${ev.id}`,
          source: ev.taskId,
          target: ev.resourceId,
          relation: 'observed',
          label: 'BLOCKED ON',
        });
      }

      if ((ev.type === 'IPC_SEND' || ev.type === 'IPC_RECEIVE') && ev.channelId) {
        linkList.push({
          id: `lnk-ipc-${ev.id}`,
          source: ev.taskId,
          target: ev.channelId,
          relation: 'observed',
          label: ev.type === 'IPC_SEND' ? 'MSG SEND' : 'MSG RECV',
        });
      }
    }

    // Add inferred causal edge from suspected cause
    const violationNode = Array.from(nodeMap.values()).find((n) => n.kind === 'failure');
    if (violationNode) {
      const suspectId = `SUSPECT-${incident.id}`;
      nodeMap.set(suspectId, {
        id: suspectId,
        label: `SUSPECTED: ${incident.faultType.replace('_', ' ').toUpperCase()}`,
        kind: 'event',
        description: incident.suspectedCause,
        supportingEventIds: incident.supportingEventIds,
      });
      linkList.push({
        id: `lnk-inf-${suspectId}`,
        source: suspectId,
        target: violationNode.id,
        relation: 'inferred',
        label: 'SUSPECTED CAUSE',
      });
    }

    return {
      nodes: Array.from(nodeMap.values()),
      links: linkList,
    };
  }, [incident, tasks]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const width = 760;
    const height = 440;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const g = svg.append('g');
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.4, 3])
      .on('zoom', (event) => {
        g.attr('transform', event.transform.toString());
      });

    svg.call(zoom);

    const filteredLinks = links.filter((l) =>
      relationFilter === 'all' ? true : l.relation === relationFilter
    );

    const simulation = d3
      .forceSimulation<CausalityNode>(nodes)
      .force(
        'link',
        d3
          .forceLink<CausalityNode, CausalityLink>(filteredLinks)
          .id((d) => d.id)
          .distance(115)
      )
      .force('charge', d3.forceManyBody().strength(-320))
      .force('center', d3.forceCenter(width / 2, height / 2));

    const linkGroup = g
      .append('g')
      .selectAll('line')
      .data(filteredLinks)
      .enter()
      .append('line')
      .attr('stroke', (d) => (d.relation === 'inferred' ? '#D9A441' : '#92948F'))
      .attr('stroke-width', 1.3)
      .attr('stroke-dasharray', (d) => (d.relation === 'inferred' ? '5 4' : null));

    const linkLabels = g
      .append('g')
      .selectAll('text')
      .data(filteredLinks)
      .enter()
      .append('text')
      .attr('font-family', 'IBM Plex Mono, monospace')
      .attr('font-size', '8px')
      .attr('fill', '#92948F')
      .attr('text-anchor', 'middle')
      .text((d) => d.label);

    const nodeGroup = g
      .append('g')
      .selectAll('g')
      .data(nodes)
      .enter()
      .append('g')
      .style('cursor', 'pointer')
      .on('click', (_e, d) => {
        onSelectNode(d);
      })
      .call(
        d3
          .drag<SVGGElement, CausalityNode>()
          .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on('drag', (event, d) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          })
      );

    nodeGroup.each(function (d) {
      const sel = d3.select(this);
      const isSelected = selectedNodeId === d.id;
      if (d.kind === 'task') {
        sel
          .append('circle')
          .attr('r', 15)
          .attr('fill', '#101214')
          .attr('stroke', isSelected ? '#F56835' : '#F0EDE5')
          .attr('stroke-width', isSelected ? 2.5 : 1.5);
      } else if (d.kind === 'resource') {
        sel
          .append('polygon')
          .attr('points', '0,-15 13,-7 13,7 0,15 -13,7 -13,-7')
          .attr('fill', '#101214')
          .attr('stroke', isSelected ? '#F56835' : '#D9A441')
          .attr('stroke-width', isSelected ? 2.5 : 1.5);
      } else if (d.kind === 'ipc') {
        sel
          .append('polygon')
          .attr('points', '0,-14 14,0 0,14 -14,0')
          .attr('fill', '#101214')
          .attr('stroke', isSelected ? '#F56835' : '#888B90')
          .attr('stroke-width', isSelected ? 2.5 : 1.5);
      } else if (d.kind === 'failure') {
        sel
          .append('circle')
          .attr('r', 17)
          .attr('fill', '#1C0D0C')
          .attr('stroke', '#FF493D')
          .attr('stroke-width', 2.4);
      } else {
        sel
          .append('circle')
          .attr('r', 9)
          .attr('fill', '#17191C')
          .attr('stroke', '#D9A441')
          .attr('stroke-dasharray', '3 2')
          .attr('stroke-width', 1.5);
      }

      sel
        .append('text')
        .attr('dy', 26)
        .attr('text-anchor', 'middle')
        .attr('font-family', 'IBM Plex Mono, monospace')
        .attr('font-size', '9px')
        .attr('fill', d.kind === 'failure' ? '#FF493D' : '#F0EDE5')
        .text(d.label);
    });

    simulation.on('tick', () => {
      linkGroup
        .attr('x1', (d) => (d.source as CausalityNode).x ?? 0)
        .attr('y1', (d) => (d.source as CausalityNode).y ?? 0)
        .attr('x2', (d) => (d.target as CausalityNode).x ?? 0)
        .attr('y2', (d) => (d.target as CausalityNode).y ?? 0);

      linkLabels
        .attr(
          'x',
          (d) => (((d.source as CausalityNode).x ?? 0) + ((d.target as CausalityNode).x ?? 0)) / 2
        )
        .attr(
          'y',
          (d) => (((d.source as CausalityNode).y ?? 0) + ((d.target as CausalityNode).y ?? 0)) / 2 - 4
        );

      nodeGroup.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    return () => {
      simulation.stop();
    };
  }, [nodes, links, relationFilter, selectedNodeId, resetTick, onSelectNode]);

  return (
    <div className="border border-hairline bg-slatebase/80 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
        <div className="flex items-center gap-2">
          <span className="tv-label">CAUSALITY GRAPH</span>
          <select
            aria-label="Filter causality relationships"
            value={relationFilter}
            onChange={(e) =>
              setRelationFilter(e.target.value as 'all' | 'observed' | 'inferred')
            }
            className="bg-obsidian border border-hairline px-2 py-0.5 text-[10px] font-mono text-ivory"
          >
            <option value="all">ALL RELATIONSHIPS</option>
            <option value="observed">OBSERVED ONLY</option>
            <option value="inferred">INFERRED ONLY</option>
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setResetTick((t) => t + 1)}
            className="px-2 py-0.5 border border-hairline bg-obsidian text-[10px] font-mono text-stone hover:text-ivory inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Layout
          </button>
          <button
            type="button"
            onClick={() => setResetTick((t) => t + 1)}
            className="px-2 py-0.5 border border-hairline bg-obsidian text-[10px] font-mono text-stone hover:text-ivory inline-flex items-center gap-1"
          >
            <Maximize2 className="w-3 h-3" />
            Fit
          </button>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox="0 0 760 440"
        className="w-full h-[380px] md:h-[440px] bg-obsidian/70 border border-hairline/50"
        role="img"
        aria-label="Interactive Causality Map graph"
      />

      <div className="flex flex-wrap items-center gap-4 text-[10px] font-mono text-stone pt-1">
        <span>○ Task</span>
        <span>⬡ Mutex/Resource</span>
        <span>◇ IPC Channel</span>
        <span className="text-critical">◎ Failure Event</span>
        <span className="text-amber">--- Inferred Cause</span>
      </div>
    </div>
  );
};
