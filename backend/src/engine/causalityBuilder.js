/**
 * Evidence-based Causality Graph builder.
 * Separates observed instrumentation links from inferred causal links.
 */

export function buildCausalityMap(incident, tasks = []) {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const nodes = new Map();
  const edges = [];

  const events = [...(incident.events || [])].sort((a, b) => a.timestampUs - b.timestampUs);

  const ensureNode = (id, node) => {
    if (!nodes.has(id)) {
      nodes.set(id, { id, ...node });
    } else if (node.supportingEventIds?.length) {
      const existing = nodes.get(id);
      existing.supportingEventIds = Array.from(
        new Set([...existing.supportingEventIds, ...node.supportingEventIds])
      );
    }
  };

  for (const ev of events) {
    const t = taskMap.get(ev.taskId);
    ensureNode(ev.taskId, {
      label: t ? `${t.name} (${ev.taskId})` : ev.taskId,
      kind: 'task',
      description: t?.description || `Instrumented task ${ev.taskId}`,
      timingInfo: `Priority P${t?.priority ?? ev.priority}`,
      supportingEventIds: [ev.id],
    });

    if (ev.jobId) {
      const jobNodeId = `JOB-${ev.taskId}-${ev.jobId}`;
      ensureNode(jobNodeId, {
        label: `Job ${ev.jobId}`,
        kind: 'job',
        description: `Execution job ${ev.jobId} of ${ev.taskId}`,
        supportingEventIds: [ev.id],
      });
      edges.push({
        id: `edge-job-${ev.id}`,
        source: ev.taskId,
        target: jobNodeId,
        relationType: 'associated_with',
        evidenceKind: 'observed',
        label: 'EXECUTED JOB',
        supportingEventIds: [ev.id],
      });
    }

    if (ev.resourceId) {
      const resKind = ev.resourceId.startsWith('MTX') ? 'mutex' : 'resource';
      ensureNode(ev.resourceId, {
        label: ev.resourceId,
        kind: resKind,
        description: `Shared synchronization primitive ${ev.resourceId}`,
        supportingEventIds: [ev.id],
      });

      if (ev.type === 'MUTEX_ACQUIRE' || ev.type === 'MUTEX_ACQUIRED') {
        edges.push({
          id: `edge-acq-${ev.id}`,
          source: ev.taskId,
          target: ev.resourceId,
          relationType: 'acquired',
          evidenceKind: 'observed',
          label: 'ACQUIRED',
          supportingEventIds: [ev.id],
        });
      } else if (ev.type === 'MUTEX_RELEASE' || ev.type === 'MUTEX_RELEASED') {
        edges.push({
          id: `edge-rel-${ev.id}`,
          source: ev.taskId,
          target: ev.resourceId,
          relationType: 'released',
          evidenceKind: 'observed',
          label: 'RELEASED',
          supportingEventIds: [ev.id],
        });
      } else if (ev.type === 'TASK_BLOCKED' || ev.type === 'MUTEX_WAIT') {
        edges.push({
          id: `edge-wait-${ev.id}`,
          source: ev.taskId,
          target: ev.resourceId,
          relationType: 'waited_for',
          evidenceKind: 'observed',
          label: 'WAITED FOR',
          supportingEventIds: [ev.id],
        });
      }
    }

    if (ev.channelId) {
      ensureNode(ev.channelId, {
        label: ev.channelId,
        kind: 'ipc_channel',
        description: `QNX IPC channel ${ev.channelId}`,
        supportingEventIds: [ev.id],
      });

      if (ev.type === 'IPC_SEND') {
        edges.push({
          id: `edge-send-${ev.id}`,
          source: ev.taskId,
          target: ev.channelId,
          relationType: 'sent',
          evidenceKind: 'observed',
          label: 'MSG SEND',
          supportingEventIds: [ev.id],
        });
      } else if (ev.type === 'IPC_RECEIVE') {
        edges.push({
          id: `edge-recv-${ev.id}`,
          source: ev.taskId,
          target: ev.channelId,
          relationType: 'received',
          evidenceKind: 'observed',
          label: 'MSG RECEIVE',
          supportingEventIds: [ev.id],
        });
      } else if (ev.type === 'IPC_REPLY') {
        edges.push({
          id: `edge-rep-${ev.id}`,
          source: ev.taskId,
          target: ev.channelId,
          relationType: 'replied',
          evidenceKind: 'observed',
          label: 'MSG REPLY',
          supportingEventIds: [ev.id],
        });
      } else if (ev.type === 'TASK_BLOCKED' || ev.type === 'IPC_TIMEOUT') {
        edges.push({
          id: `edge-ipc-wait-${ev.id}`,
          source: ev.taskId,
          target: ev.channelId,
          relationType: 'waited_for',
          evidenceKind: 'observed',
          label: ev.type === 'IPC_TIMEOUT' ? 'IPC TIMEOUT' : 'REPLY WAIT',
          supportingEventIds: [ev.id],
        });
      }
    }

    if (ev.type === 'DEADLINE_VIOLATION' || ev.type === 'DEADLINE_MISS') {
      const deadlineNodeId = `DEADLINE-${ev.taskId}-${incident.id}`;
      ensureNode(deadlineNodeId, {
        label: `Deadline ${incident.expectedDeadlineUs} µs`,
        kind: 'deadline',
        description: `Configured deadline threshold for ${ev.taskId}`,
        timingInfo: `Expected <= ${incident.expectedDeadlineUs} µs`,
        supportingEventIds: [ev.id],
      });
      ensureNode(ev.id, {
        label:
          incident.overrunUs !== null && incident.overrunUs !== undefined
            ? `VIOLATION +${incident.overrunUs} µs`
            : 'DEADLINE VIOLATION',
        kind: 'event',
        description: ev.detail || 'Recorded deadline violation event',
        timingInfo: `Timestamp ${ev.timestampUs} µs`,
        supportingEventIds: [ev.id, ...(ev.relatedEventIds || [])],
      });
      edges.push({
        id: `edge-viol-${ev.id}`,
        source: ev.taskId,
        target: deadlineNodeId,
        relationType: 'violated',
        evidenceKind: 'observed',
        label: 'VIOLATED DEADLINE',
        supportingEventIds: [ev.id],
      });
      edges.push({
        id: `edge-viol-ev-${ev.id}`,
        source: deadlineNodeId,
        target: ev.id,
        relationType: 'associated_with',
        evidenceKind: 'observed',
        label: 'TRIGGERED',
        supportingEventIds: [ev.id],
      });
    }

    if (ev.type === 'TASK_COMPLETE') {
      edges.push({
        id: `edge-comp-${ev.id}`,
        source: ev.taskId,
        target: `INCIDENT-${incident.id}`,
        relationType: 'completed',
        evidenceKind: 'observed',
        label: 'COMPLETED',
        supportingEventIds: [ev.id],
      });
    }
  }

  const incidentNodeId = `INCIDENT-${incident.id}`;
  ensureNode(incidentNodeId, {
    label: `Incident ${incident.id}`,
    kind: 'incident',
    description: incident.suspectedCause,
    timingInfo:
      incident.overrunUs !== null && incident.overrunUs !== undefined
        ? `Overrun +${incident.overrunUs} µs`
        : 'Completion unknown',
    supportingEventIds: incident.supportingEventIds || [],
  });

  if (incident.faultType) {
    const suspectNodeId = `SUSPECT-${incident.id}`;
    ensureNode(suspectNodeId, {
      label: `Suspected: ${incident.faultType.replace(/_/g, ' ').toUpperCase()}`,
      kind: 'event',
      description: incident.suspectedCause,
      supportingEventIds: incident.supportingEventIds || [],
    });
    edges.push({
      id: `edge-suspect-${incident.id}`,
      source: suspectNodeId,
      target: incidentNodeId,
      relationType: 'suspected_contributor',
      evidenceKind: 'inferred',
      label: 'SUSPECTED CONTRIBUTOR',
      supportingEventIds: incident.supportingEventIds || [],
    });
  }

  return {
    incidentId: incident.id,
    nodes: Array.from(nodes.values()),
    edges,
  };
}
