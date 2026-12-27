const configuredBackend = import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL;
export const API_BASE = (configuredBackend || (import.meta.env.DEV ? '' : window.location.origin)).replace(/\/$/, '');
const websocketOrigin = (API_BASE || window.location.origin).replace(/^http/, 'ws');
export const WS_BASE = (import.meta.env.VITE_WS_URL || websocketOrigin).replace(/\/$/, '');

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body as T;
}

export function getDemoMatch() {
  return apiRequest<import('../types/match').Match>('/api/matches/demo');
}

export function getChatMessages() {
  return apiRequest<{ messages: import('../types/match').ChatMessage[] }>('/api/matches/demo/chat');
}

export function getLeaderboard() {
  return apiRequest<{ leaderboard: any[] }>('/api/matches/demo/leaderboard');
}
