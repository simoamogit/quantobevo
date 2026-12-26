import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRomeTimestamp,
  formatDurationIt,
  formatRomeDayHeading,
  getRomeTimeHHmm,
  isValidDateKey,
  shiftDateKey,
  toRomeDateKey,
} from './romeDate';
import { parseAmountInput } from './validation';
import {
  buildDailySummaries,
  buildDayDetail,
  buildHistoryPayload,
  buildPodSummaries,
  computeFlavorStats,
  computeGoalStreak,
  computeHourlyRhythm,
  estimatePodDaysLeft,
  findByRequestId,
  switchActivePod,
} from './tracker';
import type { PodLog, PodRecord, WaterLog } from '../types';

test('toRomeDateKey gestisce cambio giorno in inverno (CET) ed estate (CEST)', () => {
  assert.equal(toRomeDateKey('2026-01-15T22:59:59Z'), '2026-01-15');
  assert.equal(toRomeDateKey('2026-01-15T23:00:00Z'), '2026-01-16');
  assert.equal(toRomeDateKey('2026-07-15T21:59:59Z'), '2026-07-15');
  assert.equal(toRomeDateKey('2026-07-15T22:00:00Z'), '2026-07-16');
});

test('buildRomeTimestamp e getRomeTimeHHmm sono coerenti su CET e CEST', () => {
  const winterIso = buildRomeTimestamp('2026-01-15', '09:30');
  assert.equal(toRomeDateKey(winterIso), '2026-01-15');
  assert.equal(getRomeTimeHHmm(winterIso), '09:30');

  const summerIso = buildRomeTimestamp('2026-07-15', '23:45');
  assert.equal(toRomeDateKey(summerIso), '2026-07-15');
  assert.equal(getRomeTimeHHmm(summerIso), '23:45');
});

test('isValidDateKey e shiftDateKey funzionano sui cambi di mese e anno', () => {
  assert.equal(isValidDateKey('2026-02-28'), true);
  assert.equal(isValidDateKey('2026-02-29'), false);
  assert.equal(shiftDateKey('2026-01-01', -1), '2025-12-31');
  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
  assert.equal(formatRomeDayHeading('2026-12-25', '2026-12-25'), 'Oggi');
  assert.equal(formatRomeDayHeading('2026-12-24', '2026-12-25'), 'Ieri');
});

test('parseAmountInput valida quantità in ml in modo rigoroso', () => {
  assert.deepEqual(parseAmountInput('250'), { ok: true, value: 250 });
  assert.deepEqual(parseAmountInput(' 1000 '), { ok: true, value: 1000 });
  assert.equal(parseAmountInput('').ok, false);
  assert.equal(parseAmountInput('0').ok, false);
  assert.equal(parseAmountInput('-150').ok, false);
  assert.equal(parseAmountInput('12.5').ok, false);
  assert.equal(parseAmountInput('15000').ok, false);
});

test('findByRequestId evita registrazioni duplicate accidentali', () => {
  const logs: WaterLog[] = [
    {
      id: 'w1',
      amount_ml: 250,
      logged_at: '2026-12-25T10:00:00Z',
      local_date: '2026-12-25',
      note: null,
      client_request_id: 'req-123',
    },
  ];
  assert.equal(findByRequestId(logs, 'req-123')?.id, 'w1');
  assert.equal(findByRequestId(logs, 'req-999'), undefined);
});

test('computeGoalStreak conta i giorni consecutivi fino ad oggi o ieri', () => {
  const map = new Map<string, number>([
    ['2026-12-26', 1000], // oggi non ancora completo
    ['2026-12-25', 2200],
    ['2026-12-24', 2000],
    ['2026-12-23', 2100],
    ['2026-12-22', 1200], // interrompe la streak
  ]);
  assert.equal(computeGoalStreak(map, 2000, '2026-12-26'), 3);

  map.set('2026-12-26', 2500);
  assert.equal(computeGoalStreak(map, 2000, '2026-12-26'), 4);
});

test('computeHourlyRhythm calcola target e media oraria nella fascia scelta', () => {
  const r = computeHourlyRhythm(1000, 2000, 8, 20, 14);
  assert.equal(r.elapsedHours, 6);
  assert.equal(r.targetAtNowMl, 1000);
  assert.equal(r.diffMl, 0);
  assert.equal(r.mlPerHour, 167);
});

test('estimatePodDaysLeft e computeFlavorStats producono medie accurate', () => {
  assert.equal(estimatePodDaysLeft(2000, 5000, 1000), 3);
  assert.equal(estimatePodDaysLeft(5200, 5000, 1000), 0);
  assert.equal(estimatePodDaysLeft(1000, 5000, 0), null);

  const pods: PodRecord[] = [
    { id: 'p1', name: 'Limone', started_at: '2026-12-01T08:00:00Z', ended_at: '2026-12-06T08:00:00Z', is_active: false, rating: 5 },
    { id: 'p2', name: 'limone', started_at: '2026-12-10T08:00:00Z', ended_at: '2026-12-13T08:00:00Z', is_active: false, rating: 4 },
    { id: 'p3', name: 'Pesca', started_at: '2026-12-20T08:00:00Z', ended_at: null, is_active: true },
  ];
  const logs: PodLog[] = [
    { id: 'l1', pod_id: 'p1', amount_ml: 4000, logged_at: '2026-12-02T10:00:00Z', local_date: '2026-12-02', note: null, client_request_id: null },
    { id: 'l2', pod_id: 'p2', amount_ml: 2000, logged_at: '2026-12-11T10:00:00Z', local_date: '2026-12-11', note: null, client_request_id: null },
  ];
  const summaries = buildPodSummaries(pods, logs, '2026-12-26T08:00:00Z', 5000, 500);
  const stats = computeFlavorStats(summaries);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].flavor_name, 'limone');
  assert.equal(stats[0].pods_count, 2);
  assert.equal(stats[0].avg_ml, 3000);
  assert.equal(stats[0].avg_days, 4);
  assert.equal(stats[0].avg_rating, 4.5);
});

test('switchActivePod salva valutazione e nota del pod chiuso', () => {
  const initialPods: PodRecord[] = [
    { id: 'p1', name: 'Pesca', started_at: '2026-12-20T08:00:00Z', ended_at: null, is_active: true },
  ];
  const switched = switchActivePod(initialPods, 'Lime', 'p2', '2026-12-25T10:00:00Z', 4, 'Buonissimo');
  assert.equal(switched.activePod.name, 'Lime');
  const prev = switched.pods.find((p) => p.id === 'p1');
  assert.equal(prev?.rating, 4);
  assert.equal(prev?.note, 'Buonissimo');
  assert.equal(prev?.is_active, false);
});

test('buildHistoryPayload aggrega confronti mensili, best day e ricerca note', () => {
  const waterLogs: WaterLog[] = [
    { id: 'w1', amount_ml: 2000, logged_at: '2026-12-25T10:00:00Z', local_date: '2026-12-25', note: 'Palestra', client_request_id: null },
    { id: 'w2', amount_ml: 1500, logged_at: '2026-11-10T10:00:00Z', local_date: '2026-11-10', note: null, client_request_id: null },
  ];
  const podLogs: PodLog[] = [];
  const pods: PodRecord[] = [{ id: 'p1', name: 'Limone', started_at: '2026-12-01T08:00:00Z', ended_at: null, is_active: true }];
  const notes = new Map([['2026-12-25', 'Giornata calda e palestra']]);

  const payload = buildHistoryPayload(waterLogs, podLogs, pods, notes, 2000, 'palestra', '2026-12-26');
  assert.equal(payload.current_month_water_ml, 2000);
  assert.equal(payload.prev_month_water_ml, 1500);
  assert.equal(payload.best_day?.local_date, '2026-12-25');
  assert.equal(payload.notes_matches.length, 2);
  assert.equal(payload.recent_7_days.length, 7);

  const detail = buildDayDetail('2026-12-25', waterLogs, podLogs, pods, notes.get('2026-12-25') ?? null);
  assert.equal(detail.daily_note, 'Giornata calda e palestra');
  assert.equal(buildDailySummaries(waterLogs, podLogs, notes).length, 2);
});

test('formatDurationIt formatta durate leggibili in italiano', () => {
  assert.equal(formatDurationIt(0), 'Appena iniziato');
  assert.equal(formatDurationIt(0.5), '30 minuti');
  assert.equal(formatDurationIt(24), '1 giorno');
  assert.equal(formatDurationIt(52), '2 giorni e 4 ore');
});
