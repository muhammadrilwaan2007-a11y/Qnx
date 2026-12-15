import { apiClient } from './api';
import { IncidentSchema } from '../types/schemas';
import type {
  Incident,
  InvestigationStatus,
  ReferenceTrace,
  TraceComparisonResult,
} from '../types';
import { z } from 'zod';

export const incidentService = {
  async listIncidents(): Promise<Incident[]> {
    const res = await apiClient.get('/api/incidents');
    return z.array(IncidentSchema).parse(res.data);
  },

  async getIncident(id: string): Promise<Incident> {
    const res = await apiClient.get(`/api/incidents/${encodeURIComponent(id)}`);
    return IncidentSchema.parse(res.data);
  },

  async analyzeIncident(id: string, includeAi = false): Promise<Incident> {
    const res = await apiClient.post(`/api/incidents/${encodeURIComponent(id)}/analyze`, {
      includeAi,
    });
    return IncidentSchema.parse(res.data);
  },

  async updateIncident(
    id: string,
    patch: { notes?: string; investigationStatus?: InvestigationStatus }
  ): Promise<Incident> {
    const res = await apiClient.patch(`/api/incidents/${encodeURIComponent(id)}`, patch);
    return IncidentSchema.parse(res.data);
  },

  async deleteIncident(id: string): Promise<{ id: string; deleted: boolean }> {
    const res = await apiClient.delete(`/api/incidents/${encodeURIComponent(id)}`);
    return res.data;
  },

  async compareIncident(
    id: string,
    referenceTraceId?: string
  ): Promise<TraceComparisonResult> {
    const res = await apiClient.get(`/api/incidents/${encodeURIComponent(id)}/compare`, {
      params: referenceTraceId ? { referenceTraceId } : undefined,
    });
    return res.data;
  },

  async listReferenceTraces(): Promise<ReferenceTrace[]> {
    const res = await apiClient.get('/api/traces/reference');
    return res.data;
  },

  async captureReferenceTrace(scenario?: string): Promise<ReferenceTrace> {
    const res = await apiClient.post('/api/traces/reference', {
      scenario: scenario || 'healthy_baseline',
    });
    return res.data;
  },

  async exportIncident(id: string, format: 'json' | 'csv' = 'json'): Promise<unknown> {
    const res = await apiClient.get(`/api/incidents/${encodeURIComponent(id)}/export`, {
      params: { format },
      responseType: format === 'csv' ? 'text' : 'json',
    });
    return res.data;
  },

  async getIncidentReport(id: string): Promise<unknown> {
    const res = await apiClient.get(`/api/incidents/${encodeURIComponent(id)}/report`);
    return res.data;
  },
};
