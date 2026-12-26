import {
  DEFAULT_PREFERENCES,
  type DayDetail,
  type FlavorStats,
  type HistoryPayload,
  type PodInventoryItem,
  type PodLog,
  type PodRecord,
  type PodSummary,
  type TodayState,
  type UserPreferences,
  type WaterLog,
} from '../types';
import { API_BASE_URL, getSupabaseClient } from './supabase';
import {
  buildDayDetail,
  buildHistoryPayload,
  buildPodSummaries,
  computeFlavorStats,
  computeGoalStreak,
  computeLast3DaysPodAvg,
  findByRequestId,
  generateClientId,
  sumAmounts,
  switchActivePod,
} from '../utils/tracker';
import { shiftDateKey, toRomeDateKey } from '../utils/romeDate';

const LOCAL_STORAGE_KEY = 'quanto_bevo_local_store_v2';
const OFFLINE_QUEUE_KEY = 'quanto_bevo_offline_queue_v1';

interface LocalStore {
  water_logs: WaterLog[];
  pods: PodRecord[];
  pod_logs: PodLog[];
  daily_notes: Record<string, string>;
  inventory: PodInventoryItem[];
  preferences: UserPreferences;
}

export interface OfflineQueueItem {
  id: string;
  kind: 'add-water' | 'add-pod';
  payload: {
    amount_ml: number;
    note?: string | null;
    logged_at?: string;
    client_request_id: string;
    link_to_pod?: boolean;
  };
  created_at: string;
}

let slowServerListener: ((isSlow: boolean) => void) | null = null;
let inFlightSlowCount = 0;

export function setSlowServerListener(listener: ((isSlow: boolean) => void) | null): void {
  slowServerListener = listener;
}

export function getOfflineQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(queue: OfflineQueueItem[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore storage quota errors
  }
}

export function enqueueOfflineAction(item: Omit<OfflineQueueItem, 'id' | 'created_at'>): OfflineQueueItem {
  const queue = getOfflineQueue();
  const next: OfflineQueueItem = {
    ...item,
    id: generateClientId(),
    created_at: new Date().toISOString(),
  };
  saveOfflineQueue([...queue, next]);
  return next;
}

export function clearOfflineQueue(): void {
  saveOfflineQueue([]);
}

function readLocalStore(): LocalStore {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY) || localStorage.getItem('quanto_bevo_local_store_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalStore>;
      const water_logs = Array.isArray(parsed.water_logs) ? parsed.water_logs : [];
      const pod_logs = Array.isArray(parsed.pod_logs) ? parsed.pod_logs : [];
      let pods = Array.isArray(parsed.pods) ? parsed.pods : [];
      if (!pods.some((p) => p.is_active)) {
        pods = [
          {
            id: generateClientId(),
            name: 'Pod Air Up #1',
            started_at: new Date().toISOString(),
            ended_at: null,
            is_active: true,
            rating: null,
            note: null,
          },
          ...pods,
        ];
      }
      const next: LocalStore = {
        water_logs,
        pods,
        pod_logs,
        daily_notes: parsed.daily_notes && typeof parsed.daily_notes === 'object' ? parsed.daily_notes : {},
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
        preferences: {
          ...DEFAULT_PREFERENCES,
          ...(parsed.preferences ?? {}),
        },
      };
      return next;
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
        rating: null,
        note: null,
      },
    ],
    pod_logs: [],
    daily_notes: {},
    inventory: [],
    preferences: { ...DEFAULT_PREFERENCES },
  };
  writeLocalStore(fresh);
  return fresh;
}

function writeLocalStore(store: LocalStore): void {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
}

export function clearLocalStore(): void {
  localStorage.removeItem(LOCAL_STORAGE_KEY);
  localStorage.removeItem('quanto_bevo_local_store_v1');
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const supabase = getSupabaseClient();
  const sessionRes = supabase ? await supabase.auth.getSession() : null;
  const token = sessionRes?.data.session?.access_token;

  if (!token) {
    throw new Error('Sessione scaduta. Accedi nuovamente.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Render free-tier wake-up indicator after 3.2s
  let markedSlow = false;
  const slowTimer = window.setTimeout(() => {
    markedSlow = true;
    inFlightSlowCount += 1;
    slowServerListener?.(true);
  }, 3200);

  try {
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
  } finally {
    window.clearTimeout(slowTimer);
    if (markedSlow) {
      inFlightSlowCount = Math.max(0, inFlightSlowCount - 1);
      if (inFlightSlowCount === 0) {
        slowServerListener?.(false);
      }
    }
  }
}

export interface PodsPayload {
  pods: PodSummary[];
  flavor_stats: FlavorStats[];
  inventory: PodInventoryItem[];
  pod_target_ml: number;
  last_3_days_pod_avg_ml: number;
}

export interface TrackerClient {
  getTodayState(dateKey?: string): Promise<TodayState>;
  addWater(input: {
    amount_ml: number;
    note?: string | null;
    logged_at?: string;
    client_request_id?: string;
    link_to_pod?: boolean;
  }): Promise<WaterLog>;
  updateWater(id: string, input: { amount_ml?: number; note?: string | null; logged_at?: string }): Promise<WaterLog>;
  deleteWater(id: string): Promise<void>;
  addPodLog(input: {
    amount_ml: number;
    note?: string | null;
    logged_at?: string;
    client_request_id?: string;
    pod_id?: string;
  }): Promise<PodLog>;
  updatePodLog(
    id: string,
    input: { amount_ml?: number; note?: string | null; logged_at?: string; pod_id?: string }
  ): Promise<PodLog>;
  deletePodLog(id: string): Promise<void>;
  getPods(): Promise<PodsPayload>;
  changePod(input: { name: string | null; prev_rating?: number | null; prev_note?: string | null }): Promise<PodSummary>;
  reopenPod(id: string): Promise<void>;
  updatePod(id: string, input: { name?: string; rating?: number | null; note?: string | null }): Promise<PodRecord>;
  deletePod(id: string): Promise<void>;
  upsertInventory(flavor_name: string, quantity: number): Promise<PodInventoryItem>;
  deleteInventory(id: string): Promise<void>;
  saveDailyNote(dateKey: string, note: string): Promise<string | null>;
  getHistory(searchQuery?: string): Promise<HistoryPayload>;
  getDayDetail(dateKey: string): Promise<DayDetail>;
  getPreferences(): Promise<UserPreferences>;
  updatePreferences(input: Partial<UserPreferences>): Promise<UserPreferences & { migration_required?: boolean }>;
  deleteAccount(confirmation: string): Promise<void>;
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
  getPods() {
    return apiFetch<PodsPayload>('/api/pods');
  },
  async changePod(input) {
    const res = await apiFetch<{ active_pod: PodSummary }>('/api/pods/change', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.active_pod;
  },
  async reopenPod(id) {
    await apiFetch(`/api/pods/${encodeURIComponent(id)}/reopen`, { method: 'POST' });
  },
  updatePod(id, input) {
    return apiFetch<PodRecord>(`/api/pods/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  async deletePod(id) {
    await apiFetch(`/api/pods/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  upsertInventory(flavor_name, quantity) {
    return apiFetch<PodInventoryItem>('/api/inventory', {
      method: 'PUT',
      body: JSON.stringify({ flavor_name, quantity }),
    });
  },
  async deleteInventory(id) {
    await apiFetch(`/api/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async saveDailyNote(dateKey, note) {
    const res = await apiFetch<{ local_date: string; note: string | null }>(
      `/api/daily-notes/${encodeURIComponent(dateKey)}`,
      { method: 'PUT', body: JSON.stringify({ note }) }
    );
    return res.note;
  },
  getHistory(searchQuery = '') {
    const q = searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : '';
    return apiFetch<HistoryPayload>(`/api/history${q}`);
  },
  getDayDetail(dateKey) {
    return apiFetch<DayDetail>(`/api/history/${encodeURIComponent(dateKey)}`);
  },
  getPreferences() {
    return apiFetch<UserPreferences>('/api/preferences');
  },
  updatePreferences(input) {
    return apiFetch<UserPreferences & { migration_required?: boolean }>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  async deleteAccount(confirmation) {
    await apiFetch('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ confirmation }),
    });
  },
};

export async function flushOfflineQueue(): Promise<number> {
  if (!navigator.onLine) return 0;
  const queue = getOfflineQueue();
  if (queue.length === 0) return 0;

  const remaining: OfflineQueueItem[] = [];
  let synced = 0;

  for (const item of queue) {
    try {
      if (item.kind === 'add-water') {
        await remoteTrackerClient.addWater(item.payload);
      } else {
        await remoteTrackerClient.addPodLog(item.payload);
      }
      synced += 1;
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineQueue(remaining);
  return synced;
}

export const localTrackerClient: TrackerClient = {
  async getTodayState(dateKey) {
    const store = readLocalStore();
    const todayKey = toRomeDateKey();
    const targetDate = dateKey ?? todayKey;
    const last3Avg = computeLast3DaysPodAvg(store.pod_logs, todayKey);
    const summaries = buildPodSummaries(store.pods, store.pod_logs, undefined, store.preferences.pod_target_ml, last3Avg);
    const activePod = summaries.find((p) => p.is_active) ?? null;

    const waterLogs = store.water_logs
      .filter((w) => w.local_date === targetDate)
      .sort((a, b) => Date.parse(b.logged_at) - Date.parse(a.logged_at));

    const podNameMap = new Map(store.pods.map((p) => [p.id, p.name]));
    const podLogs = store.pod_logs
      .filter((p) => p.local_date === targetDate)
      .sort((a, b) => Date.parse(b.logged_at) - Date.parse(a.logged_at))
      .map((p) => ({ ...p, pod_name: podNameMap.get(p.pod_id) ?? 'Pod Air Up' }));

    const waterByDate = new Map<string, number>();
    for (const w of store.water_logs) {
      waterByDate.set(w.local_date, (waterByDate.get(w.local_date) ?? 0) + w.amount_ml);
    }
    const streakDays = computeGoalStreak(waterByDate, store.preferences.daily_goal_ml, todayKey);
    let recent7Hits = 0;
    for (let i = 0; i < 7; i += 1) {
      if ((waterByDate.get(shiftDateKey(todayKey, -i)) ?? 0) >= store.preferences.daily_goal_ml) {
        recent7Hits += 1;
      }
    }

    return {
      local_date: targetDate,
      water_total_ml: sumAmounts(waterLogs),
      pod_today_ml: sumAmounts(podLogs),
      daily_note: store.daily_notes[targetDate] ?? null,
      active_pod: activePod,
      water_logs: waterLogs,
      pod_logs: podLogs,
      streak_days: streakDays,
      recent_7_days_goal_hits: recent7Hits,
      last_3_days_pod_avg_ml: last3Avg,
      preferences: store.preferences,
      all_pods_brief: store.pods.map((p) => ({ id: p.id, name: p.name, is_active: p.is_active })),
    };
  },

  async addWater(input) {
    const store = readLocalStore();
    const duplicate = findByRequestId(store.water_logs, input.client_request_id);
    if (duplicate) return duplicate;

    const loggedAt = input.logged_at ?? new Date().toISOString();
    const localDate = toRomeDateKey(loggedAt);
    const entry: WaterLog = {
      id: generateClientId(),
      amount_ml: input.amount_ml,
      logged_at: loggedAt,
      local_date: localDate,
      note: input.note?.trim() || null,
      client_request_id: input.client_request_id ?? null,
    };
    store.water_logs = [entry, ...store.water_logs];

    if (input.link_to_pod) {
      const activePod = store.pods.find((p) => p.is_active);
      if (activePod) {
        store.pod_logs = [
          {
            id: generateClientId(),
            pod_id: activePod.id,
            pod_name: activePod.name,
            amount_ml: input.amount_ml,
            logged_at: loggedAt,
            local_date: localDate,
            note: input.note?.trim() || null,
            client_request_id: null,
          },
          ...store.pod_logs,
        ];
      }
    }

    writeLocalStore(store);
    return entry;
  },

  async updateWater(id, input) {
    const store = readLocalStore();
    const idx = store.water_logs.findIndex((w) => w.id === id);
    if (idx === -1) throw new Error('Registrazione acqua non trovata.');
    const nextLoggedAt = input.logged_at ?? store.water_logs[idx].logged_at;
    const updated: WaterLog = {
      ...store.water_logs[idx],
      ...(input.amount_ml !== undefined ? { amount_ml: input.amount_ml } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
      logged_at: nextLoggedAt,
      local_date: toRomeDateKey(nextLoggedAt),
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

    const targetPod = input.pod_id
      ? store.pods.find((p) => p.id === input.pod_id)
      : store.pods.find((p) => p.is_active);
    if (!targetPod) throw new Error('Nessun pod attivo disponibile.');

    const loggedAt = input.logged_at ?? new Date().toISOString();
    const entry: PodLog = {
      id: generateClientId(),
      pod_id: targetPod.id,
      pod_name: targetPod.name,
      amount_ml: input.amount_ml,
      logged_at: loggedAt,
      local_date: toRomeDateKey(loggedAt),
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
    const nextLoggedAt = input.logged_at ?? store.pod_logs[idx].logged_at;
    const nextPodId = input.pod_id ?? store.pod_logs[idx].pod_id;
    const updated: PodLog = {
      ...store.pod_logs[idx],
      pod_id: nextPodId,
      ...(input.amount_ml !== undefined ? { amount_ml: input.amount_ml } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
      logged_at: nextLoggedAt,
      local_date: toRomeDateKey(nextLoggedAt),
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
    const last3Avg = computeLast3DaysPodAvg(store.pod_logs);
    const summaries = buildPodSummaries(store.pods, store.pod_logs, undefined, store.preferences.pod_target_ml, last3Avg);
    return {
      pods: summaries,
      flavor_stats: computeFlavorStats(summaries),
      inventory: [...store.inventory].sort((a, b) => a.flavor_name.localeCompare(b.flavor_name)),
      pod_target_ml: store.preferences.pod_target_ml,
      last_3_days_pod_avg_ml: last3Avg,
    };
  },

  async changePod(input) {
    const store = readLocalStore();
    const nowIso = new Date().toISOString();
    const result = switchActivePod(
      store.pods,
      input.name,
      generateClientId(),
      nowIso,
      input.prev_rating ?? null,
      input.prev_note ?? null
    );
    store.pods = result.pods;
    writeLocalStore(store);
    return {
      ...result.activePod,
      total_ml: 0,
      logs_count: 0,
      duration_hours: 0,
      estimated_days_left: null,
    };
  },

  async reopenPod(id) {
    const store = readLocalStore();
    const nowIso = new Date().toISOString();
    if (!store.pods.some((p) => p.id === id)) throw new Error('Pod non trovato.');
    store.pods = store.pods.map((p) => {
      if (p.id === id) return { ...p, is_active: true, ended_at: null };
      if (p.is_active) return { ...p, is_active: false, ended_at: nowIso };
      return p;
    });
    writeLocalStore(store);
  },

  async updatePod(id, input) {
    const store = readLocalStore();
    const idx = store.pods.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Pod non trovato.');
    const cur = store.pods[idx];
    store.pods[idx] = {
      ...cur,
      ...(input.name !== undefined ? { name: input.name.trim().slice(0, 60) } : {}),
      ...(input.rating !== undefined ? { rating: input.rating } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
    };
    writeLocalStore(store);
    return store.pods[idx];
  },

  async deletePod(id) {
    const store = readLocalStore();
    const target = store.pods.find((p) => p.id === id);
    if (!target) throw new Error('Pod non trovato.');
    if (target.is_active) throw new Error('Non puoi eliminare il pod attivo.');
    store.pod_logs = store.pod_logs.filter((l) => l.pod_id !== id);
    store.pods = store.pods.filter((p) => p.id !== id);
    writeLocalStore(store);
  },

  async upsertInventory(flavor_name, quantity) {
    const store = readLocalStore();
    const cleanName = flavor_name.trim().slice(0, 60);
    const idx = store.inventory.findIndex((i) => i.flavor_name.toLowerCase() === cleanName.toLowerCase());
    if (idx >= 0) {
      store.inventory[idx] = { ...store.inventory[idx], flavor_name: cleanName, quantity };
      writeLocalStore(store);
      return store.inventory[idx];
    }
    const created: PodInventoryItem = { id: generateClientId(), flavor_name: cleanName, quantity };
    store.inventory = [...store.inventory, created];
    writeLocalStore(store);
    return created;
  },

  async deleteInventory(id) {
    const store = readLocalStore();
    store.inventory = store.inventory.filter((i) => i.id !== id);
    writeLocalStore(store);
  },

  async saveDailyNote(dateKey, note) {
    const store = readLocalStore();
    const trimmed = note.trim();
    if (!trimmed) {
      delete store.daily_notes[dateKey];
      writeLocalStore(store);
      return null;
    }
    store.daily_notes[dateKey] = trimmed;
    writeLocalStore(store);
    return trimmed;
  },

  async getHistory(searchQuery = '') {
    const store = readLocalStore();
    const notesMap = new Map(Object.entries(store.daily_notes));
    return buildHistoryPayload(
      store.water_logs,
      store.pod_logs,
      store.pods,
      notesMap,
      store.preferences.daily_goal_ml,
      searchQuery
    );
  },

  async getDayDetail(dateKey) {
    const store = readLocalStore();
    return buildDayDetail(
      dateKey,
      store.water_logs,
      store.pod_logs,
      store.pods,
      store.daily_notes[dateKey] ?? null
    );
  },

  async getPreferences() {
    return readLocalStore().preferences;
  },

  async updatePreferences(input) {
    const store = readLocalStore();
    store.preferences = { ...store.preferences, ...input };
    writeLocalStore(store);
    return store.preferences;
  },

  async deleteAccount() {
    clearLocalStore();
  },
};
