import { z } from 'zod';

export const CanonicalEventTypes = [
  'TASK_RELEASE',
  'TASK_START',
  'TASK_COMPLETE',
  'TASK_BLOCKED',
  'TASK_RESUMED',
  'IPC_SEND',
  'IPC_RECEIVE',
  'IPC_REPLY',
  'IPC_TIMEOUT',
  'MUTEX_WAIT',
  'MUTEX_ACQUIRED',
  'MUTEX_ACQUIRE',
  'MUTEX_RELEASED',
  'MUTEX_RELEASE',
  'DEADLINE_MISS',
  'DEADLINE_VIOLATION',
  'WATCHDOG_TIMEOUT',
  'FAULT_INJECTED',
  'INCIDENT_CAPTURED',
  'RECORDER_STARTED',
  'RECORDER_PAUSED',
  'RECORDER_STOPPED',
  'BUFFER_OVERFLOW',
];

export const EventTypeSchema = z.enum(CanonicalEventTypes);

export const BackendSourceSchema = z.enum(['qnx', 'simulation', 'imported', 'demo', 'live_qnx']);

export const IncomingEventSchema = z.object({
  id: z.string().min(1).optional(),
  sequenceNumber: z.coerce.number().int().nonnegative().optional().default(0),
  sessionId: z.string().min(1).optional(),
  targetId: z.string().min(1).optional(),
  taskId: z.string().min(1),
  jobId: z.string().min(1).optional(),
  timestampUs: z.coerce.number().nonnegative().optional(),
  monotonicNs: z.coerce.number().nonnegative().optional(),
  cycleCount: z.coerce.number().nonnegative().optional(),
  type: EventTypeSchema,
  nativeType: z.string().optional(),
  priority: z.coerce.number().int().min(0).max(255).default(0),
  durationUs: z.coerce.number().nonnegative().optional(),
  relativeDeadlineUs: z.coerce.number().nonnegative().optional(),
  deadlineUs: z.coerce.number().nonnegative().optional(),
  absoluteDeadlineUs: z.coerce.number().nonnegative().optional(),
  resourceId: z.string().optional(),
  channelId: z.string().optional(),
  relatedEventIds: z.array(z.string()).default([]),
  faultId: z.string().optional(),
  incidentId: z.string().optional(),
  source: BackendSourceSchema.optional(),
  detail: z.string().optional(),
});

export const EventQuerySchema = z.object({
  taskId: z.string().min(1).optional(),
  type: z.string().min(1).optional(),
  eventType: z.string().min(1).optional(),
  sessionId: z.string().min(1).optional(),
  source: BackendSourceSchema.optional(),
  startUs: z.coerce.number().nonnegative().optional(),
  endUs: z.coerce.number().nonnegative().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});
