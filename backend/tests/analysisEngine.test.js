import { describe, expect, it } from '@jest/globals';
import { analyzeIncidentEvidence } from '../src/services/analysisService.js';
import { buildExecutionIntervals } from '../src/engine/intervalBuilder.js';
import { buildCausalityMap } from '../src/engine/causalityBuilder.js';
import { compareTraces } from '../src/engine/traceComparator.js';
import { DEFAULT_TASKS } from '../src/services/targetService.js';

describe('AnalysisEngine, IntervalBuilder, CausalityBuilder & TraceComparator', () => {
  it('identifies supported priority inversion cause with sufficient evidence', () => {
    const events = [
      { id: 'E1', taskId: 'T-LOG', timestampUs: 100, type: 'TASK_START', priority: 15 },
      { id: 'E2', taskId: 'T-LOG', timestampUs: 120, type: 'MUTEX_ACQUIRE', priority: 15, resourceId: 'MTX-1' },
      { id: 'E3', taskId: 'T-CTRL', timestampUs: 150, type: 'TASK_START', priority: 60 },
      { id: 'E4', taskId: 'T-CTRL', timestampUs: 170, type: 'TASK_BLOCKED', priority: 60, resourceId: 'MTX-1', relatedEventIds: ['E2'] },
      { id: 'E5', taskId: 'T-IPC', timestampUs: 200, type: 'TASK_START', priority: 35 },
      { id: 'E6', taskId: 'T-LOG', timestampUs: 600, type: 'MUTEX_RELEASE', priority: 15, resourceId: 'MTX-1' },
      { id: 'E7', taskId: 'T-CTRL', timestampUs: 750, type: 'DEADLINE_VIOLATION', priority: 60, deadlineUs: 600, durationUs: 700, resourceId: 'MTX-1' },
    ];

    const res = analyzeIncidentEvidence(
      {
        id: 'TV-9001',
        affectedTaskId: 'T-CTRL',
        expectedDeadlineUs: 600,
        actualCompletionUs: 700,
        overrunUs: 100,
        events,
      },
      DEFAULT_TASKS
    );

    expect(res.detectedPattern).toBe('priority_inversion');
    expect(res.evidenceLevel).toBe('sufficient evidence');
    expect(res.supportingEventIds).toEqual(expect.arrayContaining(['E2', 'E4', 'E6', 'E7']));
  });

  it('reports insufficient evidence when snapshot has no events', () => {
    const res = analyzeIncidentEvidence(
      {
        id: 'TV-EMPTY',
        affectedTaskId: 'T-CTRL',
        expectedDeadlineUs: 600,
        actualCompletionUs: null,
        overrunUs: null,
        events: [],
      },
      DEFAULT_TASKS
    );
    expect(res.evidenceLevel).toBe('insufficient evidence');
    expect(res.evidenceLimitations.length).toBeGreaterThan(0);
  });

  it('handles missing completion event pairs gracefully in intervalBuilder', () => {
    const intervals = buildExecutionIntervals([
      { id: 'E1', taskId: 'T-CTRL', jobId: 'J1', timestampUs: 100, type: 'TASK_START', priority: 50 },
      { id: 'E2', taskId: 'T-CTRL', jobId: 'J1', timestampUs: 700, type: 'DEADLINE_VIOLATION', priority: 50 },
    ]);

    expect(intervals.length).toBeGreaterThanOrEqual(2);
    const incomplete = intervals.find((i) => i.incomplete === true);
    expect(incomplete).toBeDefined();
    expect(incomplete.state).toBe('deadline_violation');
  });

  it('builds causality graph distinguishing observed vs inferred edges', () => {
    const inc = {
      id: 'TV-CAUS',
      faultType: 'priority_inversion',
      affectedTaskId: 'T-CTRL',
      expectedDeadlineUs: 600,
      overrunUs: 120,
      suspectedCause: 'Priority inversion',
      supportingEventIds: ['E1'],
      events: [
        { id: 'E1', taskId: 'T-LOG', timestampUs: 10, type: 'MUTEX_ACQUIRE', priority: 15, resourceId: 'MTX-A' },
        { id: 'E2', taskId: 'T-CTRL', timestampUs: 20, type: 'TASK_BLOCKED', priority: 60, resourceId: 'MTX-A' },
        { id: 'E3', taskId: 'T-CTRL', timestampUs: 620, type: 'DEADLINE_VIOLATION', priority: 60 },
      ],
    };

    const map = buildCausalityMap(inc, DEFAULT_TASKS);
    expect(map.nodes.some((n) => n.kind === 'mutex' && n.id === 'MTX-A')).toBe(true);
    expect(map.edges.some((e) => e.evidenceKind === 'observed' && e.relationType === 'acquired')).toBe(true);
    expect(map.edges.some((e) => e.evidenceKind === 'inferred' && e.relationType === 'suspected_contributor')).toBe(true);
  });

  it('returns unavailable comparison when no healthy reference trace exists', () => {
    const res = compareTraces(null, {
      id: 'TV-QNX-1',
      source: 'qnx',
      affectedTaskId: 'T-CTRL',
      events: [],
    });
    expect(res.available).toBe(false);
    expect(res.referenceTrace).toBeNull();
  });
});
