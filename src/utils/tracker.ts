import type {
  DayDetail,
  DaySummary,
  FlavorStats,
  HistoryPayload,
  PodLog,
  PodRecord,
  PodSummary,
  WaterLog,
} from '../types';
import { getRomeCurrentHourFloat, shiftDateKey, toRomeDateKey } from './romeDate';

export function sumAmounts(items: ReadonlyArray<{ amount_ml: number }>): number {
  let total = 0;
  for (const item of items) {
    total += item.amount_ml;
  }
  return total;
}

export function findByRequestId<T extends { client_request_id: string | null }>(
  items: ReadonlyArray<T>,
  requestId: string | null | undefined
): T | undefined {
  if (!requestId) return undefined;
  return items.find((item) => item.client_request_id === requestId);
}

export function computePodDurationHours(pod: Pick<PodRecord, 'started_at' | 'ended_at'>, nowIso?: string): number {
  const startMs = Date.parse(pod.started_at);
  const endMs = pod.ended_at ? Date.parse(pod.ended_at) : nowIso ? Date.parse(nowIso) : Date.now();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return 0;
  }
  return (endMs - startMs) / 3_600_000;
}

/**
 * Calcola la media giornaliera di consumo pod degli ultimi 3 giorni calendario.
 */
export function computeLast3DaysPodAvg(
  podLogs: ReadonlyArray<PodLog>,
  todayKey = toRomeDateKey()
): number {
  const validKeys = new Set([todayKey, shiftDateKey(todayKey, -1), shiftDateKey(todayKey, -2)]);
  let sum = 0;
  const activeDays = new Set<string>();
  for (const log of podLogs) {
    const key = log.local_date || toRomeDateKey(log.logged_at);
    if (validKeys.has(key)) {
      sum += log.amount_ml;
      activeDays.add(key);
    }
  }
  if (activeDays.size === 0) return 0;
  return Math.round(sum / activeDays.size);
}

/**
 * Stima i giorni rimasti per il pod attivo in base alla soglia e al ritmo recente.
 */
export function estimatePodDaysLeft(
  consumedMl: number,
  targetMl: number,
  recentDailyAvgMl: number
): number | null {
  if (recentDailyAvgMl <= 0) return null;
  const remaining = Math.max(0, targetMl - consumedMl);
  if (remaining === 0) return 0;
  return Math.max(0.5, Math.round((remaining / recentDailyAvgMl) * 10) / 10);
}

export function buildPodSummaries(
  pods: ReadonlyArray<PodRecord>,
  podLogs: ReadonlyArray<PodLog>,
  nowIso?: string,
  podTargetMl = 5000,
  recentDailyAvgMl = 0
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
        estimated_days_left: pod.is_active
          ? estimatePodDaysLeft(stats.total, podTargetMl, recentDailyAvgMl)
          : null,
      };
    });
}

/**
 * Calcola le statistiche medie di resa per ciascun gusto Air Up (solo pod conclusi o con almeno una registrazione).
 */
export function computeFlavorStats(podSummaries: ReadonlyArray<PodSummary>): FlavorStats[] {
  const map = new Map<
    string,
    { label: string; count: number; totalMl: number; totalHours: number; ratingSum: number; ratingCount: number }
  >();

  for (const pod of podSummaries) {
    if (pod.total_ml <= 0 && pod.is_active) continue;
    const key = pod.name.trim().toLowerCase();
    const cur = map.get(key) ?? {
      label: pod.name.trim(),
      count: 0,
      totalMl: 0,
      totalHours: 0,
      ratingSum: 0,
      ratingCount: 0,
    };
    cur.count += 1;
    cur.totalMl += pod.total_ml;
    cur.totalHours += pod.duration_hours;
    if (typeof pod.rating === 'number' && pod.rating >= 1 && pod.rating <= 5) {
      cur.ratingSum += pod.rating;
      cur.ratingCount += 1;
    }
    map.set(key, cur);
  }

  return [...map.values()]
    .map((item) => ({
      flavor_name: item.label,
      pods_count: item.count,
      avg_ml: Math.round(item.totalMl / item.count),
      avg_days: Math.round((item.totalHours / item.count / 24) * 10) / 10,
      avg_rating: item.ratingCount > 0 ? Math.round((item.ratingSum / item.ratingCount) * 10) / 10 : null,
    }))
    .sort((a, b) => b.avg_ml - a.avg_ml);
}

/**
 * Calcola la streak consecutiva di giorni in cui l'obiettivo giornaliero è stato raggiunto.
 * Se oggi non è ancora raggiunto ma ieri sì, conta i giorni consecutivi fino a ieri.
 */
export function computeGoalStreak(
  waterTotalsByDate: ReadonlyMap<string, number>,
  dailyGoalMl: number,
  todayKey = toRomeDateKey()
): number {
  if (dailyGoalMl <= 0) return 0;
  let cursor = todayKey;
  if ((waterTotalsByDate.get(cursor) ?? 0) < dailyGoalMl) {
    cursor = shiftDateKey(cursor, -1);
  }
  let streak = 0;
  while ((waterTotalsByDate.get(cursor) ?? 0) >= dailyGoalMl) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

/**
 * Calcola la media oraria attuale rispetto alla fascia oraria giornaliera personalizzata.
 */
export function computeHourlyRhythm(
  waterTodayMl: number,
  dailyGoalMl: number,
  dayStartHour: number,
  dayEndHour: number,
  currentHourFloat = getRomeCurrentHourFloat()
): { elapsedHours: number; targetAtNowMl: number; mlPerHour: number; diffMl: number } {
  const safeEnd = Math.max(dayStartHour + 1, dayEndHour);
  const totalWindow = safeEnd - dayStartHour;
  const elapsed = Math.max(0, Math.min(totalWindow, currentHourFloat - dayStartHour));
  const targetAtNowMl = Math.round((elapsed / totalWindow) * dailyGoalMl);
  const mlPerHour = elapsed >= 0.25 ? Math.round(waterTodayMl / elapsed) : waterTodayMl;
  return {
    elapsedHours: Math.round(elapsed * 10) / 10,
    targetAtNowMl,
    mlPerHour,
    diffMl: waterTodayMl - targetAtNowMl,
  };
}

export function buildDailySummaries(
  waterLogs: ReadonlyArray<WaterLog>,
  podLogs: ReadonlyArray<PodLog>,
  dailyNotesMap: ReadonlyMap<string, string> = new Map(),
  limitDays = 365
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
        daily_note: dailyNotesMap.get(dateKey) ?? null,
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

  for (const [dateKey, note] of dailyNotesMap.entries()) {
    if (note.trim().length > 0) {
      const day = ensureDay(dateKey);
      day.daily_note = note;
    }
  }

  return [...map.values()]
    .sort((a, b) => (a.local_date < b.local_date ? 1 : -1))
    .slice(0, limitDays);
}

export function buildHistoryPayload(
  waterLogs: ReadonlyArray<WaterLog>,
  podLogs: ReadonlyArray<PodLog>,
  pods: ReadonlyArray<PodRecord>,
  dailyNotesMap: ReadonlyMap<string, string>,
  dailyGoalMl: number,
  searchQuery = '',
  todayKey = toRomeDateKey()
): HistoryPayload {
  const days = buildDailySummaries(waterLogs, podLogs, dailyNotesMap, 365);
  const waterByDate = new Map<string, number>();
  for (const d of days) {
    if (d.water_ml > 0) waterByDate.set(d.local_date, d.water_ml);
  }

  const streakDays = computeGoalStreak(waterByDate, dailyGoalMl, todayKey);
  const last3DaysPodAvg = computeLast3DaysPodAvg(podLogs, todayKey);

  // Recent 7 days in chronological order (oldest -> today)
  const dayByKey = new Map(days.map((d) => [d.local_date, d]));
  const recent7Days: DaySummary[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const k = shiftDateKey(todayKey, -i);
    recent7Days.push(
      dayByKey.get(k) ?? {
        local_date: k,
        water_ml: 0,
        water_count: 0,
        pod_ml: 0,
        pod_count: 0,
        daily_note: dailyNotesMap.get(k) ?? null,
      }
    );
  }

  const currentYearPrefix = todayKey.slice(0, 4);
  const currentMonthPrefix = todayKey.slice(0, 7);
  const [cy, cm] = currentMonthPrefix.split('-').map(Number);
  const prevMonthDate = new Date(Date.UTC(cy, cm - 2, 15));
  const prevMonthPrefix = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;

  let yearWater = 0;
  let yearPod = 0;
  let bestDay: { local_date: string; water_ml: number } | null = null;
  let curMonthWater = 0;
  let curMonthActiveDays = 0;
  let prevMonthWater = 0;
  let prevMonthActiveDays = 0;

  for (const d of days) {
    if (d.local_date.startsWith(currentYearPrefix)) {
      yearWater += d.water_ml;
      yearPod += d.pod_ml;
    }
    if (d.water_ml > 0 && (!bestDay || d.water_ml > bestDay.water_ml)) {
      bestDay = { local_date: d.local_date, water_ml: d.water_ml };
    }
    if (d.local_date.startsWith(currentMonthPrefix)) {
      curMonthWater += d.water_ml;
      if (d.water_ml > 0) curMonthActiveDays += 1;
    } else if (d.local_date.startsWith(prevMonthPrefix)) {
      prevMonthWater += d.water_ml;
      if (d.water_ml > 0) prevMonthActiveDays += 1;
    }
  }

  const notesMatches: HistoryPayload['notes_matches'] = [];
  const trimmedQ = searchQuery.trim().toLowerCase();
  if (trimmedQ) {
    const podNameMap = new Map(pods.map((p) => [p.id, p.name]));
    for (const [dateKey, note] of dailyNotesMap.entries()) {
      if (note.toLowerCase().includes(trimmedQ)) {
        notesMatches.push({ kind: 'day', local_date: dateKey, note });
      }
    }
    for (const w of waterLogs) {
      if (w.note && w.note.toLowerCase().includes(trimmedQ)) {
        notesMatches.push({
          kind: 'water',
          local_date: w.local_date,
          amount_ml: w.amount_ml,
          note: w.note,
          logged_at: w.logged_at,
        });
      }
    }
    for (const p of podLogs) {
      const pName = p.pod_name ?? podNameMap.get(p.pod_id) ?? 'Pod Air Up';
      if (
        (p.note && p.note.toLowerCase().includes(trimmedQ)) ||
        pName.toLowerCase().includes(trimmedQ)
      ) {
        notesMatches.push({
          kind: 'pod',
          local_date: p.local_date,
          amount_ml: p.amount_ml,
          note: p.note || pName,
          pod_name: pName,
          logged_at: p.logged_at,
        });
      }
    }
    notesMatches.sort((a, b) => (a.local_date < b.local_date ? 1 : -1));
  }

  return {
    days,
    notes_matches: notesMatches.slice(0, 60),
    year_water_ml: yearWater,
    year_pod_ml: yearPod,
    best_day: bestDay,
    current_month_water_ml: curMonthWater,
    current_month_avg_ml: curMonthActiveDays > 0 ? Math.round(curMonthWater / curMonthActiveDays) : 0,
    prev_month_water_ml: prevMonthWater,
    prev_month_avg_ml: prevMonthActiveDays > 0 ? Math.round(prevMonthWater / prevMonthActiveDays) : 0,
    streak_days: streakDays,
    recent_7_days: recent7Days,
    last_3_days_pod_avg_ml: last3DaysPodAvg,
    daily_goal_ml: dailyGoalMl,
  };
}

export function buildDayDetail(
  dateKey: string,
  waterLogs: ReadonlyArray<WaterLog>,
  podLogs: ReadonlyArray<PodLog>,
  pods: ReadonlyArray<PodRecord>,
  dailyNote: string | null = null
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
    daily_note: dailyNote,
    water_logs: dayWater,
    pod_logs: dayPod,
  };
}

export function switchActivePod(
  pods: ReadonlyArray<PodRecord>,
  newName: string | null,
  newId: string,
  nowIso: string,
  prevRating: number | null = null,
  prevNote: string | null = null
): { pods: PodRecord[]; activePod: PodRecord } {
  const closed = pods.map((pod) =>
    pod.is_active
      ? {
          ...pod,
          is_active: false,
          ended_at: nowIso,
          rating: prevRating ?? pod.rating ?? null,
          note: prevNote?.trim() || pod.note || null,
        }
      : pod
  );

  const trimmed = newName?.trim();
  const resolvedName =
    trimmed && trimmed.length > 0 ? trimmed.slice(0, 60) : `Pod Air Up #${pods.length + 1}`;

  const activePod: PodRecord = {
    id: newId,
    name: resolvedName,
    started_at: nowIso,
    ended_at: null,
    is_active: true,
    rating: null,
    note: null,
  };

  return {
    pods: [activePod, ...closed],
    activePod,
  };
}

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
