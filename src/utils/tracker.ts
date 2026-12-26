import type { DayDetail, DaySummary, PodLog, PodRecord, PodSummary, WaterLog } from '../types';
import { toRomeDateKey } from './romeDate';

/**
 * Somma i ml di un elenco di registrazioni.
 */
export function sumAmounts(items: ReadonlyArray<{ amount_ml: number }>): number {
  let total = 0;
  for (const item of items) {
    total += item.amount_ml;
  }
  return total;
}

/**
 * Verifica se esiste già una registrazione con lo stesso client_request_id
 * per evitare doppi tap / invii duplicati accidentali.
 */
export function findByRequestId<T extends { client_request_id: string | null }>(
  items: ReadonlyArray<T>,
  requestId: string | null | undefined
): T | undefined {
  if (!requestId) return undefined;
  return items.find((item) => item.client_request_id === requestId);
}

/**
 * Calcola la durata in ore di un pod rispetto all'istante di fine o a `now`.
 */
export function computePodDurationHours(pod: Pick<PodRecord, 'started_at' | 'ended_at'>, nowIso?: string): number {
  const startMs = Date.parse(pod.started_at);
  const endMs = pod.ended_at ? Date.parse(pod.ended_at) : nowIso ? Date.parse(nowIso) : Date.now();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return 0;
  }
  return (endMs - startMs) / 3_600_000;
}

/**
 * Arricchisce l'elenco dei pod con consumo totale (ml), numero registrazioni e durata,
 * mantenendo il pod attivo sempre in cima e i precedenti ordinati dal più recente.
 */
export function buildPodSummaries(
  pods: ReadonlyArray<PodRecord>,
  podLogs: ReadonlyArray<PodLog>,
  nowIso?: string
): PodSummary[] {
  const totalsByPod = new Map<string, { total: number; count: number }>();

  for (const log of podLogs) {
    const current = totalsByPod.get(log.pod_id) ?? { total: 0, count: 0 };
    current.total += log.amount_ml;
    current.count += 1;
    totalsByPod.set(log.pod_id, current);
  }

  return [...pods]
    .sort((a, b) => {
      if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
      return Date.parse(b.started_at) - Date.parse(a.started_at);
    })
    .map((pod) => {
      const stats = totalsByPod.get(pod.id) ?? { total: 0, count: 0 };
      return {
        ...pod,
        total_ml: stats.total,
        logs_count: stats.count,
        duration_hours: computePodDurationHours(pod, nowIso),
      };
    });
}

/**
 * Aggrega acqua e consumo pod giorno per giorno nel fuso Europe/Rome,
 * mantenendo i due totali rigorosamente separati.
 */
export function buildDailySummaries(
  waterLogs: ReadonlyArray<WaterLog>,
  podLogs: ReadonlyArray<PodLog>,
  limitDays = 90
): DaySummary[] {
  const map = new Map<string, DaySummary>();

  const ensureDay = (dateKey: string): DaySummary => {
    let day = map.get(dateKey);
    if (!day) {
      day = {
        local_date: dateKey,
        water_ml: 0,
        water_count: 0,
        pod_ml: 0,
        pod_count: 0,
      };
      map.set(dateKey, day);
    }
    return day;
  };

  for (const w of waterLogs) {
    const key = w.local_date || toRomeDateKey(w.logged_at);
    const day = ensureDay(key);
    day.water_ml += w.amount_ml;
    day.water_count += 1;
  }

  for (const p of podLogs) {
    const key = p.local_date || toRomeDateKey(p.logged_at);
    const day = ensureDay(key);
    day.pod_ml += p.amount_ml;
    day.pod_count += 1;
  }

  return [...map.values()]
    .sort((a, b) => (a.local_date < b.local_date ? 1 : -1))
    .slice(0, limitDays);
}

/**
 * Costruisce il dettaglio di una singola giornata calendario Europe/Rome.
 */
export function buildDayDetail(
  dateKey: string,
  waterLogs: ReadonlyArray<WaterLog>,
  podLogs: ReadonlyArray<PodLog>,
  pods: ReadonlyArray<PodRecord>
): DayDetail {
  const podNames = new Map<string, string>();
  for (const pod of pods) {
    podNames.set(pod.id, pod.name);
  }

  const dayWater = waterLogs
    .filter((w) => (w.local_date || toRomeDateKey(w.logged_at)) === dateKey)
    .sort((a, b) => Date.parse(b.logged_at) - Date.parse(a.logged_at));

  const dayPod = podLogs
    .filter((p) => (p.local_date || toRomeDateKey(p.logged_at)) === dateKey)
    .sort((a, b) => Date.parse(b.logged_at) - Date.parse(a.logged_at))
    .map((p) => ({
      ...p,
      pod_name: p.pod_name ?? podNames.get(p.pod_id) ?? 'Pod Air Up',
    }));

  return {
    local_date: dateKey,
    water_ml: sumAmounts(dayWater),
    pod_ml: sumAmounts(dayPod),
    water_logs: dayWater,
    pod_logs: dayPod,
  };
}

/**
 * Esegue il cambio pod in memoria (usato dalla modalità locale e dai test unitari):
 * chiude il pod attivo corrente preservando lo storico e ne apre uno nuovo a 0 ml.
 */
export function switchActivePod(
  pods: ReadonlyArray<PodRecord>,
  newName: string | null,
  newId: string,
  nowIso: string
): { pods: PodRecord[]; activePod: PodRecord } {
  const closed = pods.map((pod) =>
    pod.is_active
      ? {
          ...pod,
          is_active: false,
          ended_at: nowIso,
        }
      : pod
  );

  const trimmed = newName?.trim();
  const resolvedName = trimmed && trimmed.length > 0 ? trimmed.slice(0, 60) : `Pod Air Up #${pods.length + 1}`;

  const activePod: PodRecord = {
    id: newId,
    name: resolvedName,
    started_at: nowIso,
    ended_at: null,
    is_active: true,
  };

  return {
    pods: [activePod, ...closed],
    activePod,
  };
}

/**
 * Genera un UUID v4 sicuro per client_request_id e identificativi locali.
 */
export function generateClientId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
