import { z } from 'zod';
import { IncomingEventSchema } from './eventSchema.js';

export const FaultCategorySchema = z.enum([
  'priority_inversion',
  'cpu_overload',
  'cpu_contention',
  'ipc_timeout',
  'execution_delay',
  'task_delay',
]);

export const SeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);

export const InvestigationStatusSchema = z.enum([
  'open',
  'investigating',
  'reviewed',
  'resolved',
]);

export const ExecutionIntervalSchema = z.object({
  id: z.string().min(1),
  taskId: z.string().min(1),
  jobId: z.string().optional(),
  startUs: z.number().nonnegative(),
  endUs: z.number().nonnegative(),
  state: z.enum([
    'running',
    'completed',
    'waiting',
    'blocked',
    'deadline_violation',
    'idle',
  ]),
  label: z.string().optional(),
  eventIds: z.array(z.string()).default([]),
  source: z.string().optional(),
});

export const IncidentSnapshotInputSchema = z.object({
  id: z.string().min(1).optional(),
  sessionId: z.string().min(1).optional(),
  targetId: z.string().min(1).optional(),
  faultType: FaultCategorySchema.default('execution_delay'),
  severity: SeveritySchema.optional(),
  affectedTaskId: z.string().min(1),
  affectedJobId: z.string().optional(),
  expectedDeadlineUs: z.coerce.number().nonnegative(),
  actualCompletionUs: z.coerce.number().nonnegative().nullable().optional(),
  overrunUs: z.coerce.number().nonnegative().nullable().optional(),
  capturedAt: z.string().optional(),
  source: z.enum(['qnx', 'simulation', 'imported']).optional(),
  events: z.array(IncomingEventSchema).default([]),
  intervals: z.array(ExecutionIntervalSchema).optional(),
  overflowStats: z
    .object({
      capacity: z.number().int().nonnegative().optional(),
      storedEvents: z.number().int().nonnegative().optional(),
      overwrittenEvents: z.number().int().nonnegative().optional(),
    })
    .optional(),
  clockInfo: z
    .object({
      cyclesPerSec: z.number().nonnegative().optional(),
      clockSource: z.string().optional(),
    })
    .optional(),
  notes: z.string().optional(),
  windowStartUs: z.number().nonnegative().optional(),
  windowEndUs: z.number().nonnegative().optional(),
});

export const IncidentUpdateSchema = z.object({
  notes: z.string().max(10000).optional(),
  investigationStatus: InvestigationStatusSchema.optional(),
});

export const ReferenceTraceCreateSchema = z.object({
  targetId: z.string().min(1).optional(),
  sessionId: z.string().min(1).optional(),
  scenario: z.string().min(1).default('healthy_baseline'),
  configuration: z.record(z.any()).optional().default({}),
  source: z.enum(['qnx', 'simulation', 'imported']).optional(),
});

export const IncidentIdParamSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_.:-]+$/, 'Invalid incident identifier format'),
});

export const IncidentListQuerySchema = z.object({
  source: z.enum(['qnx', 'simulation', 'imported']).optional(),
  faultType: FaultCategorySchema.optional(),
  severity: SeveritySchema.optional(),
  status: InvestigationStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
