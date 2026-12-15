import axios from 'axios';
import { useSettingsStore } from '../stores/settingsStore';
import { useSystemStore } from '../stores/systemStore';

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000',
  timeout: 6000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const apiUrl = useSettingsStore.getState().apiUrl;
  if (apiUrl) {
    config.baseURL = apiUrl;
  }

  const controlToken = useSystemStore.getState().controlToken;
  if (controlToken && controlToken.trim().length > 0) {
    config.headers = config.headers ?? {};
    config.headers['x-control-token'] = controlToken.trim();
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    const payload = response.data;
    if (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      'success' in payload &&
      payload.success === true &&
      'data' in payload
    ) {
      response.data = payload.data;
    }
    return response;
  },
  (error) => {
    const apiErr = error?.response?.data?.error;
    if (apiErr && typeof apiErr.message === 'string') {
      const codePrefix = apiErr.code ? `${apiErr.code}: ` : '';
      error.message = `${codePrefix}${apiErr.message}`;
    }
    return Promise.reject(error);
  }
);
