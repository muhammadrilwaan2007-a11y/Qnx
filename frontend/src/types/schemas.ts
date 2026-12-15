import { z } from 'zod';

export const TaskStateSchema = z.enum([
  'running',
  'completed',
  'waiting',
  'blocked',
  'deadline_violation',
  'idle',
]);

export const EventTypeSchema = z.enum([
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
  'MUTEX_ACQUIRE',
  'MUTEX_RELEASE',
  'DEADLINE_VIOLATION',
  'DEADLINE_MISS',
  'WATCHDOG_TIMEOUT',
  'FAULT_INJECTED',
  'INCIDENT_CAPTURED',
  'RECORDER_STARTED',
  'RECORDER_PAUSED',
  'RECORDER_STOPPED',
  'BUFFER_OVERFLOW',
]);

export const DataSourceSchema = z.enum([
  'demo',
  'live_qnx',
  'imported',
  'simulation',
  'qnx',
]);

export const FaultCategorySchema = z.enum([
  'priority_inversion',
  'cpu_overload',
  'ipc_timeout',
  'execution_delay',
]);

export const SeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);

export const InvestigationStatusSchema = z.enum([
  'open',
  'investigating',
  'reviewed',
  'resolved',
]);

export const TaskSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  priority: z.number().int().min(0).max(255),
  state: TaskStateSchema,
  deadlineUs: z.number().nonnegative(),
  color: z.string().min(1),
  description: z.string().nullable().optional().transform((v) => v ?? undefined),
});

export const ExecutionEventSchema = z.object({
  id: z.string().min(1),
  sequenceNumber: z.number().int().nonnegative().optional(),
  sessionId: z.string().optional(),
  taskId: z.string().min(1),
  jobId: z.string().nullable().optional().transform((v) => v ?? undefined),
  timestampUs: z.number().nonnegative(),
  type: EventTypeSchema,
  nativeType: z.string().optional(),
  durationUs: z.number().nonnegative().nullable().optional().transform((v) => v ?? undefined),
  priority: z.number().int().min(0).max(255).default(0),
  deadlineUs: z.number().nonnegative().nullable().optional().transform((v) => v ?? undefined),
  resourceId: z.string().nullable().optional().transform((v) => v ?? undefined),
  channelId: z.string().nullable().optional().transform((v) => v ?? undefined),
  faultId: z.string().nullable().optional().transform((v) => v ?? undefined),
  relatedEventIds: z.array(z.string()).default([]),
  incidentId: z.string().nullable().optional().transform((v) => v ?? undefined),
  source: DataSourceSchema.default('imported'),
  detail: z.string().nullable().optional().transform((v) => v ?? undefined),
});

export const ExecutionIntervalSchema = z.object({
  id: z.string().min(1),
  taskId: z.string().min(1),
  jobId: z.string().nullable().optional().transform((v) => v ?? undefined),
  startUs: z.number().nonnegative(),
  endUs: z.number().nonnegative(),
  state: TaskStateSchema,
  label: z.string().optional(),
  eventIds: z.array(z.string()).default([]),
  source: DataSourceSchema.optional(),
});

export const IncidentSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().optional(),
  targetId: z.string().optional(),
  capturedAt: z.string(),
  faultType: FaultCategorySchema,
  severity: SeveritySchema,
  affectedTaskId: z.string().min(1),
  affectedJobId: z.string().nullable().optional().transform((v) => v ?? undefined),
  expectedDeadlineUs: z.number().nonnegative(),
  actualCompletionUs: z.number().nonnegative().nullable(),
  overrunUs: z.number().nonnegative().nullable(),
  events: z.array(ExecutionEventSchema).default([]),
  intervals: z.array(ExecutionIntervalSchema).default([]),
  suspectedCause: z.string(),
  observedFacts: z.array(z.string()).optional(),
  recommendedSteps: z.array(z.string()).optional(),
  alternativeExplanations: z.array(z.string()).optional(),
  evidenceLevel: z.string().optional(),
  aiInterpretation: z
    .object({
      explanation: z.string(),
      model: z.string().optional(),
      caveats: z.array(z.string()).optional(),
      disclaimer: z.string().optional(),
    })
    .nullable()
    .optional(),
  analysis: z
    .object({
      observedFacts: z.array(z.string()).optional(),
      suspectedCause: z.string().optional(),
      alternativeExplanations: z.array(z.string()).optional(),
      recommendedSteps: z.array(z.string()).optional(),
      supportingEventIds: z.array(z.string()).optional(),
      evidenceLevel: z.string().optional(),
      evidenceLimitations: z.array(z.string()).optional(),
    })
    .optional(),
  supportingEventIds: z.array(z.string()).default([]),
  investigationStatus: InvestigationStatusSchema.default('open'),
  notes: z.string().nullable().optional().transform((v) => v ?? ''),
  source: DataSourceSchema.default('imported'),
  windowStartUs: z.number().nonnegative().nullable().optional().transform((v) => v ?? undefined),
  windowEndUs: z.number().nonnegative().nullable().optional().transform((v) => v ?? undefined),
});

export const TelemetrySchema = z.object({
  timestamp: z.string(),
  source: DataSourceSchema.optional(),
  cpuUsage: z.number().min(0).max(100).nullable(),
  memoryUsage: z.number().min(0).max(100).nullable(),
  cpuAvailable: z.boolean().optional(),
  memoryAvailable: z.boolean().optional(),
  activeTasks: z.number().int().nonnegative(),
  completedJobs: z.number().int().nonnegative().optional(),
  averageLatencyUs: z.number().nonnegative(),
  maximumLatencyUs: z.number().nonnegative(),
  ipcLatencyUs: z.number().nonnegative(),
  deadlineMisses: z.number().int().nonnegative(),
  bufferUsage: z.number().min(0).max(100),
  droppedEvents: z.number().int().nonnegative().optional(),
  targetConnected: z.boolean().optional(),
  lastHeartbeat: z.string().nullable().optional(),
});

export const SystemStatusSchema = z.object({
  connected: z.boolean(),
  backendOnline: z.boolean().optional(),
  targetConnected: z.boolean().optional(),
  targetId: z.string(),
  osVersion: z.string(),
  architecture: z.string().optional(),
  sessionId: z.string().optional(),
  recordingState: z.enum(['recording', 'paused', 'stopped', 'frozen']),
  mode: z.enum(['demo', 'live']),
  demoSimulationActive: z.boolean().optional(),
  lastHeartbeat: z.string().nullable(),
  clockFrequency: z.number().nullable().optional(),
  capabilities: z.array(z.string()).optional(),
});
