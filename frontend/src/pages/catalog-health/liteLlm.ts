import { isAxiosError } from 'axios';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';

export interface LiteLlmStatus { configured: boolean; model: string }
export interface LiteLlmSettings extends LiteLlmStatus { updatedAt: string | null; updatedBy: string | null }
export const settingsPath = '/settings?tab=litellm';
export const statusKey = ['catalog-health', 'status'] as const;
export const settingsKey = ['catalog-health', 'settings'] as const;
const prefix = '/catalog-health';

export const liteLlm = {
  settings: async () => (await client.get<LiteLlmSettings>(prefix + '/settings')).data,
  save: async (apiKey: string) => (await client.put<LiteLlmSettings>(prefix + '/settings', { apiKey })).data,
  remove: async () => (await client.delete<LiteLlmSettings>(prefix + '/settings')).data,
  test: async () => (await client.post<{ available: boolean; model: string }>(prefix + '/settings/test')).data,
};

export function useLiteLlmStatus() {
  return useQuery({
    queryKey: statusKey, staleTime: 0, retry: false,
    queryFn: async () => (await client.get<LiteLlmStatus>(prefix + '/status')).data,
  });
}

export function errorText(error: unknown, fallback: string) {
  if (!isAxiosError(error)) return fallback;
  if (error.response?.status === 403) return 'Tu cuenta no tiene permiso para esta operación.';
  const message = error.response?.data?.message;
  return typeof message === 'string' && [409, 422].includes(error.response?.status ?? 0) ? message : fallback;
}
