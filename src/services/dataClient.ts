import type { DayDetail, DaySummary, PodLog, PodRecord, PodSummary, TodayState, WaterLog } from '../types';
import { API_BASE_URL, getSupabaseClient } from './supabase';
import {
  buildDailySummaries,
  buildDayDetail,
  buildPodSummaries,
  findByRequestId,
  generateClientId,
  sumAmounts,
  switchActivePod,
} from '../utils/tracker';
import { toRomeDateKey } from '../utils/romeDate';

const LOCAL_STORAGE_KEY = 'quanto_bevo_local_store_v1';

interface LocalStore {
  water_logs: WaterLog[];
  pods: PodRecord[];
  pod_logs: PodLog[];
}

function readLocalStore(): LocalStore {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalStore>;
      if (
        Array.isArray(parsed.water_logs) &&
        Array.isArray(parsed.pods) &&
        Array.isArray(parsed.pod_logs)
      ) {
        if (parsed.pods.some((p) => p.is_active)) {
          return parsed as LocalStore;
        }
        const initialPod: PodRecord = {
          id: generateClientId(),
          name: 'Pod Air Up #1',
          started_at: new Date().toISOString(),
          ended_at: null,
          is_active: true,
        };
        const next: LocalStore = {
          water_logs: parsed.water_logs,
          pods: [initialPod, ...parsed.pods],
          pod_logs: parsed.pod_logs,
        };
        writeLocalStore(next);
        return next;
      }
    }
  } catch {
    // Fallback to clean empty store
  }

  const fresh: LocalStore = {
    water_logs: [],
    pods: [
      {
        id: generateClientId(),
        name: 'Pod Air Up #1',
        started_at: new Date().toISOString(),
        ended_at: null,
        is_active: true,
      },
    ],
    pod_logs: [],
  };
  writeLocalStore(fresh);
  return fresh;
}

function writeLocalStore(store: LocalStore): void {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const supabase = getSupabaseClient();
  const sessionRes = supabase ? await supabase.auth.getSession() : null;
  const token = sessionRes?.data.session?.access_token;

  if (!token) {
    throw new Error('Sessione scaduta. Accedi nuovamente con Google.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const msg =
      payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
        ? payload.error
        : 'Errore di comunicazione con il server. Riprova.';
    throw new Error(msg);
  }

  return payload as T;
}

export interface TrackerClient {
  getTodayState(dateKey?: string): Promise<TodayState>;
  addWater(input: { amount_ml: number; note?: string | null; client_request_id?: string }): Promise<WaterLog>;
  updateWater(id: string, input: { amount_ml?: number; note?: string | null }): Promise<WaterLog>;
  deleteWater(id: string): Promise<void>;
  addPodLog(input: { amount_ml: number; note?: string | null; client_request_id?: string }): Promise<PodLog>;
  updatePodLog(id: string, input: { amount_ml?: number; note?: string | null }): Promise<PodLog>;
  deletePodLog(id: string): Promise<void>;
  getPods(): Promise<PodSummary[]>;
  changePod(name: string | null): Promise<PodSummary>;
  renamePod(id: string, name: string): Promise<PodRecord>;
  getHistory(days?: number): Promise<DaySummary[]>;
  getDayDetail(dateKey: string): Promise<DayDetail>;
}

export const remoteTrackerClient: TrackerClient = {
  getTodayState(dateKey) {
    const query = dateKey ? `?date=${encodeURIComponent(dateKey)}` : '';
    return apiFetch<TodayState>(`/api/state${query}`);
  },
  addWater(input) {
    return apiFetch<WaterLog>('/api/water', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateWater(id, input) {
    return apiFetch<WaterLog>(`/api/water/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  async deleteWater(id) {
    await apiFetch(`/api/water/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  addPodLog(input) {
    return apiFetch<PodLog>('/api/pod-logs', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updatePodLog(id, input) {
    return apiFetch<PodLog>(`/api/pod-logs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  async deletePodLog(id) {
    await apiFetch(`/api/pod-logs/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async getPods() {
    const res = await apiFetch<{ pods: PodSummary[] }>('/api/pods');
    return res.pods;
  },
  async changePod(name) {
    const res = await apiFetch<{ active_pod: PodSummary }>('/api/pods/change', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    return res.active_pod;
  },
  renamePod(id, name) {
    return apiFetch<PodRecord>(`/api/pods/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  },
  async getHistory(days = 90) {
    const res = await apiFetch<{ days: DaySummary[] }>(`/api/history?days=${days}`);
    return res.days;
  },
  getDayDetail(dateKey) {
    return apiFetch<DayDetail>(`/api/history/${encodeURIComponent(dateKey)}`);
  },
};

export const localTrackerClient: TrackerClient = {
  async getTodayState(dateKey) {
    const store = readLocalStore();
    const targetDate = dateKey ?? toRomeDateKey();
    const summaries = buildPodSummaries(store.pods, store.pod_logs);
    const activePod = summaries.find((p) => p.is_active) ?? null;

    const waterLogs = store.water_logs
      .filter((w) => w.local_date === targetDate)
      .sort((a, b) => Date.parse(b.logged_at) - Date.parse(a.logged_at));

    const podNameMap = new Map(store.pods.map((p) => [p.id, p.name]));
    const podLogs = store.pod_logs
      .filter((p) => p.local_date === targetDate)
      .sort((a, b) => Date.parse(b.logged_at) - Date.parse(a.logged_at))
      .map((p) => ({ ...p, pod_name: podNameMap.get(p.pod_id) ?? 'Pod Air Up' }));

    return {
      local_date: targetDate,
      water_total_ml: sumAmounts(waterLogs),
      pod_today_ml: sumAmounts(podLogs),
      active_pod: activePod,
      water_logs: waterLogs,
      pod_logs: podLogs,
    };
  },

  async addWater(input) {
    const store = readLocalStore();
    const duplicate = findByRequestId(store.water_logs, input.client_request_id);
    if (duplicate) return duplicate;

    const nowIso = new Date().toISOString();
    const entry: WaterLog = {
      id: generateClientId(),
      amount_ml: input.amount_ml,
      logged_at: nowIso,
      local_date: toRomeDateKey(nowIso),
      note: input.note?.trim() || null,
      client_request_id: input.client_request_id ?? null,
    };
    store.water_logs = [entry, ...store.water_logs];
    writeLocalStore(store);
    return entry;
  },

  async updateWater(id, input) {
    const store = readLocalStore();
    const idx = store.water_logs.findIndex((w) => w.id === id);
    if (idx === -1) throw new Error('Registrazione acqua non trovata.');
    const updated: WaterLog = {
      ...store.water_logs[idx],
      ...(input.amount_ml !== undefined ? { amount_ml: input.amount_ml } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
    };
    store.water_logs[idx] = updated;
    writeLocalStore(store);
    return updated;
  },

  async deleteWater(id) {
    const store = readLocalStore();
    store.water_logs = store.water_logs.filter((w) => w.id !== id);
    writeLocalStore(store);
  },

  async addPodLog(input) {
    const store = readLocalStore();
    const duplicate = findByRequestId(store.pod_logs, input.client_request_id);
    if (duplicate) return duplicate;

    const activePod = store.pods.find((p) => p.is_active);
    if (!activePod) throw new Error('Nessun pod attivo disponibile.');

    const nowIso = new Date().toISOString();
    const entry: PodLog = {
      id: generateClientId(),
      pod_id: activePod.id,
      pod_name: activePod.name,
      amount_ml: input.amount_ml,
      logged_at: nowIso,
      local_date: toRomeDateKey(nowIso),
      note: input.note?.trim() || null,
      client_request_id: input.client_request_id ?? null,
    };
    store.pod_logs = [entry, ...store.pod_logs];
    writeLocalStore(store);
    return entry;
  },

  async updatePodLog(id, input) {
    const store = readLocalStore();
    const idx = store.pod_logs.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Registrazione pod non trovata.');
    const updated: PodLog = {
      ...store.pod_logs[idx],
      ...(input.amount_ml !== undefined ? { amount_ml: input.amount_ml } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
    };
    store.pod_logs[idx] = updated;
    writeLocalStore(store);
    const pod = store.pods.find((p) => p.id === updated.pod_id);
    return { ...updated, pod_name: pod?.name ?? 'Pod Air Up' };
  },

  async deletePodLog(id) {
    const store = readLocalStore();
    store.pod_logs = store.pod_logs.filter((p) => p.id !== id);
    writeLocalStore(store);
  },

  async getPods() {
    const store = readLocalStore();
    return buildPodSummaries(store.pods, store.pod_logs);
  },

  async changePod(name) {
    const store = readLocalStore();
    const nowIso = new Date().toISOString();
    const result = switchActivePod(store.pods, name, generateClientId(), nowIso);
    store.pods = result.pods;
    writeLocalStore(store);
    return {
      ...result.activePod,
      total_ml: 0,
      logs_count: 0,
      duration_hours: 0,
    };
  },

  async renamePod(id, name) {
    const store = readLocalStore();
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Il nome del pod non può essere vuoto.');
    const idx = store.pods.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Pod non trovato.');
    store.pods[idx] = { ...store.pods[idx], name: trimmed.slice(0, 60) };
    writeLocalStore(store);
    return store.pods[idx];
  },

  async getHistory(days = 90) {
    const store = readLocalStore();
    return buildDailySummaries(store.water_logs, store.pod_logs, days);
  },

  async getDayDetail(dateKey) {
    const store = readLocalStore();
    return buildDayDetail(dateKey, store.water_logs, store.pod_logs, store.pods);
  },
};
