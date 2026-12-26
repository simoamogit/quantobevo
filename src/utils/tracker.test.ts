import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDurationIt,
  formatRomeDayHeading,
  isValidDateKey,
  shiftDateKey,
  toRomeDateKey,
} from './romeDate';
import { parseAmountInput } from './validation';
import {
  buildDailySummaries,
  buildDayDetail,
  buildPodSummaries,
  findByRequestId,
  switchActivePod,
} from './tracker';
import type { PodLog, PodRecord, WaterLog } from '../types';

test('toRomeDateKey gestisce correttamente il cambio giorno vicino a mezzanotte in inverno (CET UTC+1)', () => {
  // 2026-01-15 22:59:59 UTC -> 23:59:59 Europe/Rome (ancora 15 gennaio)
  assert.equal(toRomeDateKey('2026-01-15T22:59:59Z'), '2026-01-15');
  // 2026-01-15 23:00:00 UTC -> 00:00:00 Europe/Rome (già 16 gennaio)
  assert.equal(toRomeDateKey('2026-01-15T23:00:00Z'), '2026-01-16');
});

test('toRomeDateKey gestisce correttamente il cambio giorno in estate (CEST UTC+2)', () => {
  // 2026-07-15 21:59:59 UTC -> 23:59:59 Europe/Rome (ancora 15 luglio)
  assert.equal(toRomeDateKey('2026-07-15T21:59:59Z'), '2026-07-15');
  // 2026-07-15 22:00:00 UTC -> 00:00:00 Europe/Rome (già 16 luglio)
  assert.equal(toRomeDateKey('2026-07-15T22:00:00Z'), '2026-07-16');
});

test('isValidDateKey e shiftDateKey funzionano sui cambi di mese e anno', () => {
  assert.equal(isValidDateKey('2026-02-28'), true);
  assert.equal(isValidDateKey('2026-02-29'), false);
  assert.equal(isValidDateKey('2026-13-01'), false);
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
  assert.equal(parseAmountInput('abc').ok, false);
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
  assert.equal(findByRequestId(logs, null), undefined);
});

test('acqua e consumo pod restano separati nello storico giornaliero e nei dettagli', () => {
  const pods: PodRecord[] = [
    {
      id: 'p1',
      name: 'Limone',
      started_at: '2026-12-24T08:00:00Z',
      ended_at: null,
      is_active: true,
    },
  ];
  const waterLogs: WaterLog[] = [
    {
      id: 'w1',
      amount_ml: 250,
      logged_at: '2026-12-25T09:00:00Z',
      local_date: '2026-12-25',
      note: 'Colazione',
      client_request_id: null,
    },
    {
      id: 'w2',
      amount_ml: 500,
      logged_at: '2026-12-24T12:00:00Z',
      local_date: '2026-12-24',
      note: null,
      client_request_id: null,
    },
  ];
  const podLogs: PodLog[] = [
    {
      id: 'pl1',
      pod_id: 'p1',
      amount_ml: 300,
      logged_at: '2026-12-25T10:00:00Z',
      local_date: '2026-12-25',
      note: null,
      client_request_id: null,
    },
  ];

  const summaries = buildDailySummaries(waterLogs, podLogs);
  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].local_date, '2026-12-25');
  assert.equal(summaries[0].water_ml, 250);
  assert.equal(summaries[0].pod_ml, 300);
  assert.equal(summaries[1].local_date, '2026-12-24');
  assert.equal(summaries[1].water_ml, 500);
  assert.equal(summaries[1].pod_ml, 0);

  const detail = buildDayDetail('2026-12-25', waterLogs, podLogs, pods);
  assert.equal(detail.water_ml, 250);
  assert.equal(detail.pod_ml, 300);
  assert.equal(detail.pod_logs[0].pod_name, 'Limone');
});

test('switchActivePod archivia il pod precedente senza perdere lo storico e azzera il nuovo', () => {
  const initialPods: PodRecord[] = [
    {
      id: 'p1',
      name: 'Pesca',
      started_at: '2026-12-20T08:00:00Z',
      ended_at: null,
      is_active: true,
    },
  ];
  const podLogs: PodLog[] = [
    {
      id: 'pl1',
      pod_id: 'p1',
      amount_ml: 1200,
      logged_at: '2026-12-21T08:00:00Z',
      local_date: '2026-12-21',
      note: null,
      client_request_id: null,
    },
    {
      id: 'pl2',
      pod_id: 'p1',
      amount_ml: 800,
      logged_at: '2026-12-22T08:00:00Z',
      local_date: '2026-12-22',
      note: null,
      client_request_id: null,
    },
  ];

  const switched = switchActivePod(initialPods, 'Lime', 'p2', '2026-12-25T10:00:00Z');
  assert.equal(switched.activePod.name, 'Lime');
  assert.equal(switched.activePod.is_active, true);
  assert.equal(switched.pods.length, 2);

  const summaries = buildPodSummaries(switched.pods, podLogs, '2026-12-25T11:00:00Z');
  assert.equal(summaries[0].id, 'p2');
  assert.equal(summaries[0].total_ml, 0);
  assert.equal(summaries[0].is_active, true);
  assert.equal(summaries[1].id, 'p1');
  assert.equal(summaries[1].total_ml, 2000);
  assert.equal(summaries[1].is_active, false);
  assert.equal(summaries[1].ended_at, '2026-12-25T10:00:00Z');
  assert.equal(summaries[1].duration_hours, 122);
});

test('formatDurationIt formatta durate leggibili in italiano', () => {
  assert.equal(formatDurationIt(0), 'Appena iniziato');
  assert.equal(formatDurationIt(0.5), '30 minuti');
  assert.equal(formatDurationIt(1), '1 ora');
  assert.equal(formatDurationIt(5), '5 ore');
  assert.equal(formatDurationIt(24), '1 giorno');
  assert.equal(formatDurationIt(52), '2 giorni e 4 ore');
});
