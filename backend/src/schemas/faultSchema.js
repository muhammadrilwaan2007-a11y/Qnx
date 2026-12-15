import { z } from 'zod';

export const PriorityInversionParamsSchema = z.object({
  highPriority: z.coerce.number().int().min(1).max(255).default(60),
  mediumPriority: z.coerce.number().int().min(1).max(255).default(35),
  lowPriority: z.coerce.number().int().min(1).max(255).default(15),
  resourceHoldUs: z.coerce.number().min(10).max(50000).default(420),
  deadlineUs: z.coerce.number().min(50).max(100000).default(600),
  mutexProtocol: z.enum(['none', 'inherit']).default('none'),
});

export const CpuOverloadParamsSchema = z.object({
  competingTasks: z.coerce.number().int().min(1).max(16).default(5),
  cpuUtilizationPct: z.coerce.number().min(10).max(100).default(96),
  workloadDurationUs: z.coerce.number().min(50).max(100000).default(860),
  targetDeadlineUs: z.coerce.number().min(50).max(100000).default(600),
});

export const IpcTimeoutParamsSchema = z.object({
  senderTaskId: z.string().min(1).default('T-CTRL'),
  receiverTaskId: z.string().min(1).default('T-IPC'),
  expectedResponseUs: z.coerce.number().min(10).max(50000).default(220),
  simulatedDelayUs: z.coerce.number().min(10).max(100000).default(760),
  timeoutThresholdUs: z.coerce.number().min(20).max(100000).default(600),
});

export const ExecutionDelayParamsSchema = z.object({
  targetTaskId: z.string().min(1).default('T-CTRL'),
  expectedDurationUs: z.coerce.number().min(10).max(50000).default(240),
  additionalDelayUs: z.coerce.number().min(0).max(100000).default(490),
  deadlineUs: z.coerce.number().min(50).max(100000).default(600),
});

export const FaultConfigSchema = z.object({
  category: z.enum([
    'priority_inversion',
    'cpu_overload',
    'ipc_timeout',
    'execution_delay',
  ]),
  priorityInversion: PriorityInversionParamsSchema.optional(),
  cpuOverload: CpuOverloadParamsSchema.optional(),
  ipcTimeout: IpcTimeoutParamsSchema.optional(),
  executionDelay: ExecutionDelayParamsSchema.optional(),
});

export const FaultInjectRequestSchema = z.object({
  config: FaultConfigSchema,
  authorizedApp: z.string().min(1).max(128).default('timevault-agent'),
  confirmed: z.boolean().default(true),
});
