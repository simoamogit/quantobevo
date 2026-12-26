import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import {
  changePodSchema,
  createLogSchema,
  dailyNoteSchema,
  inventoryUpsertSchema,
  updateLogSchema,
  updatePodSchema,
  updatePreferencesSchema,
  uuidSchema,
} from './src/utils/validation.ts';
import { isValidDateKey, shiftDateKey, toRomeDateKey } from './src/utils/romeDate.ts';
import {
  buildDailySummaries,
  buildHistoryPayload,
  buildPodSummaries,
  computeFlavorStats,
  computeGoalStreak,
  computeLast3DaysPodAvg,
  sumAmounts,
} from './src/utils/tracker.ts';
import {
  DEFAULT_PREFERENCES,
  type PodInventoryItem,
  type PodLog,
  type PodRecord,
  type UserPreferences,
  type WaterLog,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY?.trim() || '';
const IS_SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
];

const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const ALLOWED_ORIGINS = new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  ...configuredOrigins,
  ...(process.env.APP_URL ? [process.env.APP_URL.trim().replace(/\/$/, '')] : []),
]);

interface AuthenticatedRequest extends Request {
  user?: User;
  supabase?: SupabaseClient;
  accessToken?: string;
}

function createUserSupabaseClient(token: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === '42703' || // undefined column
    code === '42P01' || // undefined table
    code === 'PGRST204' || // schema cache column missing
    code === 'PGRST205' || // schema cache table missing
    code === '42883' || // undefined function
    code === 'PGRST202' || // function not found
    message.includes('does not exist') ||
    message.includes('schema cache')
  );
}

async function fetchUserPreferences(supabase: SupabaseClient, userId: string): Promise<UserPreferences> {
  const { data, error } = await supabase
    .from('profiles')
    .select('display_name, daily_goal_ml, bottle_ml, quick_amounts, day_start_hour, day_end_hour, pod_target_ml')
    .eq('id', userId)
    .maybeSingle();

  if (error && isMissingSchemaError(error)) {
    const basic = await supabase
      .from('profiles')
      .select('display_name, daily_goal_ml')
      .eq('id', userId)
      .maybeSingle();
    return {
      ...DEFAULT_PREFERENCES,
      display_name: (basic.data?.display_name as string | null) ?? '',
      daily_goal_ml: (basic.data?.daily_goal_ml as number | null) ?? DEFAULT_PREFERENCES.daily_goal_ml,
    };
  }

  if (error || !data) {
    return { ...DEFAULT_PREFERENCES };
  }

  const qa = Array.isArray(data.quick_amounts) && data.quick_amounts.length >= 2
    ? data.quick_amounts.map(Number).filter((n) => Number.isFinite(n) && n >= 10)
    : DEFAULT_PREFERENCES.quick_amounts;

  return {
    display_name: (data.display_name as string | null) ?? '',
    daily_goal_ml: Number(data.daily_goal_ml) || DEFAULT_PREFERENCES.daily_goal_ml,
    bottle_ml: Number(data.bottle_ml) || DEFAULT_PREFERENCES.bottle_ml,
    quick_amounts: qa.length >= 2 ? qa : DEFAULT_PREFERENCES.quick_amounts,
    day_start_hour: Number.isFinite(Number(data.day_start_hour)) ? Number(data.day_start_hour) : DEFAULT_PREFERENCES.day_start_hour,
    day_end_hour: Number.isFinite(Number(data.day_end_hour)) ? Number(data.day_end_hour) : DEFAULT_PREFERENCES.day_end_hour,
    pod_target_ml: Number(data.pod_target_ml) || DEFAULT_PREFERENCES.pod_target_ml,
  };
}

async function fetchPodsSafe(supabase: SupabaseClient, userId: string): Promise<PodRecord[]> {
  const { data, error } = await supabase
    .from('pods')
    .select('id, name, started_at, ended_at, is_active, rating, note')
    .eq('user_id', userId)
    .order('started_at', { ascending: false });

  if (error && isMissingSchemaError(error)) {
    const basic = await supabase
      .from('pods')
      .select('id, name, started_at, ended_at, is_active')
      .eq('user_id', userId)
      .order('started_at', { ascending: false });
    if (basic.error) throw basic.error;
    return (basic.data ?? []) as PodRecord[];
  }
  if (error) throw error;
  return (data ?? []) as PodRecord[];
}

async function fetchDailyNotesMap(supabase: SupabaseClient, userId: string, fromDate?: string): Promise<Map<string, string>> {
  let query = supabase
    .from('daily_notes')
    .select('local_date, note')
    .eq('user_id', userId);
  if (fromDate) query = query.gte('local_date', fromDate);

  const { data, error } = await query;
  if (error) {
    if (isMissingSchemaError(error)) return new Map();
    throw error;
  }
  const map = new Map<string, string>();
  for (const row of data ?? []) {
    if (row.local_date && typeof row.note === 'string' && row.note.trim()) {
      map.set(String(row.local_date), row.note);
    }
  }
  return map;
}

async function ensureActivePod(supabase: SupabaseClient, userId: string): Promise<PodRecord> {
  const existingPods = await fetchPodsSafe(supabase, userId);
  const active = existingPods.find((p) => p.is_active);
  if (active) return active;

  const fallbackName = `Pod Air Up #${existingPods.length + 1}`;
  const { data: created, error: insertError } = await supabase
    .from('pods')
    .insert({
      user_id: userId,
      name: fallbackName,
      is_active: true,
      started_at: new Date().toISOString(),
    })
    .select('id, name, started_at, ended_at, is_active')
    .single();

  if (insertError) {
    const retry = await fetchPodsSafe(supabase, userId);
    const retryActive = retry.find((p) => p.is_active);
    if (retryActive) return retryActive;
    throw insertError;
  }

  return created as PodRecord;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!IS_SUPABASE_CONFIGURED) {
    res.status(503).json({ error: 'Database cloud non ancora configurato sul server.' });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticazione richiesta.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token di sessione mancante.' });
    return;
  }

  try {
    const client = createUserSupabaseClient(token);
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Sessione scaduta o non valida. Effettua nuovamente l’accesso.' });
      return;
    }
    req.user = data.user;
    req.supabase = client;
    req.accessToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Impossibile verificare la sessione.' });
  }
}

const app = express();
app.set('trust proxy', 1);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalized = origin.replace(/\/$/, '');
      if (ALLOWED_ORIGINS.has(normalized)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origine non autorizzata da CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    credentials: false,
    maxAge: 600,
  })
);

app.use(express.json({ limit: '64kb' }));

app.use('/api', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    configured: IS_SUPABASE_CONFIGURED,
    timezone: 'Europe/Rome',
  });
});

// GET /api/preferences
app.get('/api/preferences', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const prefs = await fetchUserPreferences(req.supabase!, req.user!.id);
    res.json(prefs);
  } catch (err) {
    console.error('GET /api/preferences error:', err);
    res.status(500).json({ error: 'Errore nel caricamento delle preferenze.' });
  }
});

// PATCH /api/preferences
app.patch('/api/preferences', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = updatePreferencesSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Preferenze non valide.' });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;
  const payload: Record<string, unknown> = {
    id: userId,
    updated_at: new Date().toISOString(),
    ...parsed.data,
  };

  try {
    const { error } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' });
    if (error) {
      if (isMissingSchemaError(error)) {
        // Fallback: save only basic columns
        const basicPayload: Record<string, unknown> = { id: userId, updated_at: new Date().toISOString() };
        if (parsed.data.display_name !== undefined) basicPayload.display_name = parsed.data.display_name;
        if (parsed.data.daily_goal_ml !== undefined) basicPayload.daily_goal_ml = parsed.data.daily_goal_ml;
        await supabase.from('profiles').upsert(basicPayload, { onConflict: 'id' });
        const prefs = await fetchUserPreferences(supabase, userId);
        res.json({ ...prefs, migration_required: true });
        return;
      }
      throw error;
    }
    const prefs = await fetchUserPreferences(supabase, userId);
    res.json(prefs);
  } catch (err) {
    console.error('PATCH /api/preferences error:', err);
    res.status(500).json({ error: 'Impossibile salvare le preferenze.' });
  }
});

// PUT /api/daily-notes/:date
app.put('/api/daily-notes/:date', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const dateKey = req.params.date;
  if (!isValidDateKey(dateKey)) {
    res.status(400).json({ error: 'Data non valida.' });
    return;
  }
  const parsed = dailyNoteSchema.safeParse(typeof req.body?.note === 'string' ? req.body.note : '');
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Nota non valida.' });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;

  try {
    if (!parsed.data) {
      await supabase.from('daily_notes').delete().eq('user_id', userId).eq('local_date', dateKey);
      res.json({ local_date: dateKey, note: null });
      return;
    }
    const { error } = await supabase.from('daily_notes').upsert(
      {
        user_id: userId,
        local_date: dateKey,
        note: parsed.data,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,local_date' }
    );
    if (error) {
      if (isMissingSchemaError(error)) {
        res.status(400).json({ error: 'Esegui la migrazione 002_features.sql su Supabase per salvare le note giornaliere.' });
        return;
      }
      throw error;
    }
    res.json({ local_date: dateKey, note: parsed.data });
  } catch (err) {
    console.error('PUT /api/daily-notes error:', err);
    res.status(500).json({ error: 'Impossibile salvare la nota giornaliera.' });
  }
});

// GET /api/state?date=YYYY-MM-DD
app.get('/api/state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const supabase = req.supabase!;
  const todayKey = toRomeDateKey();
  const requestedDate = typeof req.query.date === 'string' ? req.query.date : '';
  const targetDate = isValidDateKey(requestedDate) ? requestedDate : todayKey;
  const streakLookback = shiftDateKey(todayKey, -90);

  try {
    const activePod = await ensureActivePod(supabase, user.id);
    const [allPods, prefs, waterDayRes, podDayRes, activePodLogsRes, recentWaterRes, recentPodRes, notesMap] =
      await Promise.all([
        fetchPodsSafe(supabase, user.id),
        fetchUserPreferences(supabase, user.id),
        supabase
          .from('water_logs')
          .select('id, amount_ml, logged_at, local_date, note, client_request_id')
          .eq('user_id', user.id)
          .eq('local_date', targetDate)
          .order('logged_at', { ascending: false }),
        supabase
          .from('pod_logs')
          .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id, pods(name)')
          .eq('user_id', user.id)
          .eq('local_date', targetDate)
          .order('logged_at', { ascending: false }),
        supabase
          .from('pod_logs')
          .select('amount_ml')
          .eq('user_id', user.id)
          .eq('pod_id', activePod.id),
        supabase
          .from('water_logs')
          .select('local_date, amount_ml')
          .eq('user_id', user.id)
          .gte('local_date', streakLookback),
        supabase
          .from('pod_logs')
          .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id')
          .eq('user_id', user.id)
          .gte('local_date', shiftDateKey(todayKey, -3)),
        fetchDailyNotesMap(supabase, user.id, targetDate),
      ]);

    if (waterDayRes.error) throw waterDayRes.error;
    if (podDayRes.error) throw podDayRes.error;
    if (activePodLogsRes.error) throw activePodLogsRes.error;

    const waterLogs = (waterDayRes.data ?? []) as WaterLog[];
    const podLogs = (podDayRes.data ?? []).map((row) => {
      const joinedPod = row.pods as unknown as { name?: string } | null;
      return {
        id: row.id,
        pod_id: row.pod_id,
        pod_name: joinedPod?.name ?? activePod.name,
        amount_ml: row.amount_ml,
        logged_at: row.logged_at,
        local_date: row.local_date,
        note: row.note,
        client_request_id: row.client_request_id,
      } satisfies PodLog;
    });

    const last3DaysPodAvg = computeLast3DaysPodAvg((recentPodRes.data ?? []) as PodLog[], todayKey);
    const activePodTotals = (activePodLogsRes.data ?? []) as Array<{ amount_ml: number }>;
    const activePodSummary = buildPodSummaries(
      [activePod],
      activePodTotals.map((t, i) => ({
        id: `t-${i}`,
        pod_id: activePod.id,
        amount_ml: t.amount_ml,
        logged_at: activePod.started_at,
        local_date: targetDate,
        note: null,
        client_request_id: null,
      })),
      undefined,
      prefs.pod_target_ml,
      last3DaysPodAvg
    )[0];

    const waterByDate = new Map<string, number>();
    for (const row of recentWaterRes.data ?? []) {
      const k = String(row.local_date);
      waterByDate.set(k, (waterByDate.get(k) ?? 0) + Number(row.amount_ml));
    }
    const streakDays = computeGoalStreak(waterByDate, prefs.daily_goal_ml, todayKey);
    let recent7Hits = 0;
    for (let i = 0; i < 7; i += 1) {
      if ((waterByDate.get(shiftDateKey(todayKey, -i)) ?? 0) >= prefs.daily_goal_ml) {
        recent7Hits += 1;
      }
    }

    res.json({
      local_date: targetDate,
      water_total_ml: sumAmounts(waterLogs),
      pod_today_ml: sumAmounts(podLogs),
      daily_note: notesMap.get(targetDate) ?? null,
      active_pod: activePodSummary,
      water_logs: waterLogs,
      pod_logs: podLogs,
      streak_days: streakDays,
      recent_7_days_goal_hits: recent7Hits,
      last_3_days_pod_avg_ml: last3DaysPodAvg,
      preferences: prefs,
      all_pods_brief: allPods.map((p) => ({ id: p.id, name: p.name, is_active: p.is_active })),
    });
  } catch (err) {
    console.error('GET /api/state error:', err);
    res.status(500).json({ error: 'Errore nel caricamento dei dati giornalieri.' });
  }
});

// POST /api/water
app.post('/api/water', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dati non validi.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;
  const loggedAt = parsed.data.logged_at ?? new Date().toISOString();
  const localDate = toRomeDateKey(loggedAt);

  try {
    const { data, error } = await supabase
      .from('water_logs')
      .insert({
        user_id: user.id,
        amount_ml: parsed.data.amount_ml,
        note: parsed.data.note ?? null,
        logged_at: loggedAt,
        local_date: localDate,
        client_request_id: parsed.data.client_request_id ?? null,
      })
      .select('id, amount_ml, logged_at, local_date, note, client_request_id')
      .single();

    if (error) {
      if (error.code === '23505' && parsed.data.client_request_id) {
        const { data: existing } = await supabase
          .from('water_logs')
          .select('id, amount_ml, logged_at, local_date, note, client_request_id')
          .eq('user_id', user.id)
          .eq('client_request_id', parsed.data.client_request_id)
          .maybeSingle();
        if (existing) {
          res.status(200).json(existing);
          return;
        }
      }
      throw error;
    }

    if (parsed.data.link_to_pod) {
      const targetPod = await ensureActivePod(supabase, user.id);
      await supabase.from('pod_logs').insert({
        user_id: user.id,
        pod_id: parsed.data.pod_id ?? targetPod.id,
        amount_ml: parsed.data.amount_ml,
        note: parsed.data.note ?? null,
        logged_at: loggedAt,
        local_date: localDate,
        client_request_id: null,
      });
    }

    res.status(201).json(data);
  } catch (err) {
    console.error('POST /api/water error:', err);
    res.status(500).json({ error: 'Impossibile salvare la registrazione acqua.' });
  }
});

// PATCH /api/water/:id
app.patch('/api/water/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID registrazione non valido.' });
    return;
  }
  const parsed = updateLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Modifica non valida.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;
  const updates: Record<string, unknown> = {};
  if (parsed.data.amount_ml !== undefined) updates.amount_ml = parsed.data.amount_ml;
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;
  if (parsed.data.logged_at !== undefined) {
    updates.logged_at = parsed.data.logged_at;
    updates.local_date = toRomeDateKey(parsed.data.logged_at);
  }

  try {
    const { data, error } = await supabase
      .from('water_logs')
      .update(updates)
      .eq('id', idCheck.data)
      .eq('user_id', user.id)
      .select('id, amount_ml, logged_at, local_date, note, client_request_id')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: 'Registrazione acqua non trovata.' });
      return;
    }
    res.json(data);
  } catch (err) {
    console.error('PATCH /api/water/:id error:', err);
    res.status(500).json({ error: 'Impossibile aggiornare la registrazione.' });
  }
});

// DELETE /api/water/:id
app.delete('/api/water/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID registrazione non valido.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;

  try {
    const { data, error } = await supabase
      .from('water_logs')
      .delete()
      .eq('id', idCheck.data)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: 'Registrazione acqua non trovata.' });
      return;
    }
    res.json({ ok: true, id: data.id });
  } catch (err) {
    console.error('DELETE /api/water/:id error:', err);
    res.status(500).json({ error: 'Impossibile eliminare la registrazione.' });
  }
});

// POST /api/pod-logs
app.post('/api/pod-logs', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dati non validi.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;
  const loggedAt = parsed.data.logged_at ?? new Date().toISOString();
  const localDate = toRomeDateKey(loggedAt);

  try {
    const activePod = await ensureActivePod(supabase, user.id);
    const targetPodId = parsed.data.pod_id ?? activePod.id;

    const { data, error } = await supabase
      .from('pod_logs')
      .insert({
        user_id: user.id,
        pod_id: targetPodId,
        amount_ml: parsed.data.amount_ml,
        note: parsed.data.note ?? null,
        logged_at: loggedAt,
        local_date: localDate,
        client_request_id: parsed.data.client_request_id ?? null,
      })
      .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id, pods(name)')
      .single();

    if (error) {
      if (error.code === '23505' && parsed.data.client_request_id) {
        const { data: existing } = await supabase
          .from('pod_logs')
          .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id, pods(name)')
          .eq('user_id', user.id)
          .eq('client_request_id', parsed.data.client_request_id)
          .maybeSingle();
        if (existing) {
          const joined = existing.pods as unknown as { name?: string } | null;
          res.status(200).json({ ...existing, pod_name: joined?.name ?? activePod.name });
          return;
        }
      }
      throw error;
    }

    const joined = data.pods as unknown as { name?: string } | null;
    res.status(201).json({
      id: data.id,
      pod_id: data.pod_id,
      pod_name: joined?.name ?? activePod.name,
      amount_ml: data.amount_ml,
      logged_at: data.logged_at,
      local_date: data.local_date,
      note: data.note,
      client_request_id: data.client_request_id,
    });
  } catch (err) {
    console.error('POST /api/pod-logs error:', err);
    res.status(500).json({ error: 'Impossibile salvare il consumo del pod.' });
  }
});

// PATCH /api/pod-logs/:id (supports moving entry to another pod!)
app.patch('/api/pod-logs/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID registrazione non valido.' });
    return;
  }
  const parsed = updateLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Modifica non valida.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;
  const updates: Record<string, unknown> = {};
  if (parsed.data.amount_ml !== undefined) updates.amount_ml = parsed.data.amount_ml;
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;
  if (parsed.data.pod_id !== undefined) updates.pod_id = parsed.data.pod_id;
  if (parsed.data.logged_at !== undefined) {
    updates.logged_at = parsed.data.logged_at;
    updates.local_date = toRomeDateKey(parsed.data.logged_at);
  }

  try {
    const { data, error } = await supabase
      .from('pod_logs')
      .update(updates)
      .eq('id', idCheck.data)
      .eq('user_id', user.id)
      .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id, pods(name)')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: 'Registrazione pod non trovata.' });
      return;
    }
    const joinedPod = data.pods as unknown as { name?: string } | null;
    res.json({
      id: data.id,
      pod_id: data.pod_id,
      pod_name: joinedPod?.name ?? 'Pod Air Up',
      amount_ml: data.amount_ml,
      logged_at: data.logged_at,
      local_date: data.local_date,
      note: data.note,
      client_request_id: data.client_request_id,
    });
  } catch (err) {
    console.error('PATCH /api/pod-logs/:id error:', err);
    res.status(500).json({ error: 'Impossibile aggiornare la registrazione del pod.' });
  }
});

// DELETE /api/pod-logs/:id
app.delete('/api/pod-logs/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID registrazione non valido.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;

  try {
    const { data, error } = await supabase
      .from('pod_logs')
      .delete()
      .eq('id', idCheck.data)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: 'Registrazione pod non trovata.' });
      return;
    }
    res.json({ ok: true, id: data.id });
  } catch (err) {
    console.error('DELETE /api/pod-logs/:id error:', err);
    res.status(500).json({ error: 'Impossibile eliminare la registrazione del pod.' });
  }
});

// GET /api/pods
app.get('/api/pods', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const supabase = req.supabase!;

  try {
    await ensureActivePod(supabase, user.id);

    const [pods, podLogsRes, prefs, inventoryRes] = await Promise.all([
      fetchPodsSafe(supabase, user.id),
      supabase
        .from('pod_logs')
        .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id')
        .eq('user_id', user.id),
      fetchUserPreferences(supabase, user.id),
      supabase.from('pod_inventory').select('id, flavor_name, quantity').eq('user_id', user.id).order('flavor_name'),
    ]);

    if (podLogsRes.error) throw podLogsRes.error;
    const allPodLogs = (podLogsRes.data ?? []) as PodLog[];
    const last3Avg = computeLast3DaysPodAvg(allPodLogs);
    const summaries = buildPodSummaries(pods, allPodLogs, undefined, prefs.pod_target_ml, last3Avg);
    const flavorStats = computeFlavorStats(summaries);

    let inventory: PodInventoryItem[] = [];
    if (!inventoryRes.error && Array.isArray(inventoryRes.data)) {
      inventory = inventoryRes.data as PodInventoryItem[];
    }

    res.json({
      pods: summaries,
      flavor_stats: flavorStats,
      inventory,
      pod_target_ml: prefs.pod_target_ml,
      last_3_days_pod_avg_ml: last3Avg,
    });
  } catch (err) {
    console.error('GET /api/pods error:', err);
    res.status(500).json({ error: 'Impossibile caricare lo storico dei pod.' });
  }
});

// POST /api/pods/change
app.post('/api/pods/change', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = changePodSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Nome pod non valido.' });
    return;
  }

  const supabase = req.supabase!;

  try {
    let newPod: PodRecord | null = null;
    const v2 = await supabase.rpc('change_active_pod_v2', {
      p_name: parsed.data.name ?? null,
      p_prev_rating: parsed.data.prev_rating ?? null,
      p_prev_note: parsed.data.prev_note ?? null,
    });

    if (!v2.error && v2.data) {
      newPod = v2.data as PodRecord;
    } else if (isMissingSchemaError(v2.error)) {
      const v1 = await supabase.rpc('change_active_pod', { p_name: parsed.data.name ?? null });
      if (v1.error) throw v1.error;
      newPod = v1.data as PodRecord;
    } else {
      throw v2.error;
    }

    res.status(201).json({
      active_pod: {
        ...newPod,
        total_ml: 0,
        logs_count: 0,
        duration_hours: 0,
      },
    });
  } catch (err) {
    console.error('POST /api/pods/change error:', err);
    res.status(500).json({ error: 'Impossibile registrare il cambio pod.' });
  }
});

// POST /api/pods/:id/reopen
app.post('/api/pods/:id/reopen', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID pod non valido.' });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;

  try {
    const rpc = await supabase.rpc('reopen_pod', { p_pod_id: idCheck.data });
    if (!rpc.error && rpc.data) {
      res.json({ pod: rpc.data });
      return;
    }
    if (!isMissingSchemaError(rpc.error)) {
      throw rpc.error;
    }

    // Fallback when migration 002 RPC is not yet installed
    await supabase
      .from('pods')
      .update({ is_active: false, ended_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('is_active', true);

    const { data, error } = await supabase
      .from('pods')
      .update({ is_active: true, ended_at: null })
      .eq('id', idCheck.data)
      .eq('user_id', userId)
      .select('id, name, started_at, ended_at, is_active')
      .single();

    if (error) throw error;
    res.json({ pod: data });
  } catch (err) {
    console.error('POST /api/pods/:id/reopen error:', err);
    res.status(500).json({ error: 'Impossibile riaprire il pod selezionato.' });
  }
});

// PATCH /api/pods/:id
app.patch('/api/pods/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID pod non valido.' });
    return;
  }
  const parsed = updatePodSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Modifica pod non valida.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;
  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.rating !== undefined) updates.rating = parsed.data.rating;
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;

  try {
    const { data, error } = await supabase
      .from('pods')
      .update(updates)
      .eq('id', idCheck.data)
      .eq('user_id', user.id)
      .select('id, name, started_at, ended_at, is_active, rating, note')
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error) && parsed.data.name !== undefined) {
        const basic = await supabase
          .from('pods')
          .update({ name: parsed.data.name })
          .eq('id', idCheck.data)
          .eq('user_id', user.id)
          .select('id, name, started_at, ended_at, is_active')
          .maybeSingle();
        if (basic.error) throw basic.error;
        res.json(basic.data);
        return;
      }
      throw error;
    }
    if (!data) {
      res.status(404).json({ error: 'Pod non trovato.' });
      return;
    }
    res.json(data);
  } catch (err) {
    console.error('PATCH /api/pods/:id error:', err);
    res.status(500).json({ error: 'Impossibile aggiornare il pod.' });
  }
});

// DELETE /api/pods/:id
app.delete('/api/pods/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID pod non valido.' });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;

  try {
    const { data: pod } = await supabase
      .from('pods')
      .select('id, is_active')
      .eq('id', idCheck.data)
      .eq('user_id', userId)
      .maybeSingle();

    if (!pod) {
      res.status(404).json({ error: 'Pod non trovato.' });
      return;
    }
    if (pod.is_active) {
      res.status(400).json({ error: 'Non puoi eliminare il pod attivo. Cambialo prima.' });
      return;
    }

    // Delete logs linked to this archived pod first (explicit user action)
    await supabase.from('pod_logs').delete().eq('pod_id', idCheck.data).eq('user_id', userId);
    const { error } = await supabase.from('pods').delete().eq('id', idCheck.data).eq('user_id', userId);
    if (error) throw error;

    res.json({ ok: true, id: idCheck.data });
  } catch (err) {
    console.error('DELETE /api/pods/:id error:', err);
    res.status(500).json({ error: 'Impossibile eliminare il pod.' });
  }
});

// Inventory routes
app.put('/api/inventory', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = inventoryUpsertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dati scorta non validi.' });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;

  try {
    const { data: existing, error: findErr } = await supabase
      .from('pod_inventory')
      .select('id')
      .eq('user_id', userId)
      .ilike('flavor_name', parsed.data.flavor_name)
      .maybeSingle();

    if (findErr && isMissingSchemaError(findErr)) {
      res.status(400).json({ error: 'Esegui la migrazione 002_features.sql su Supabase per usare la scorta pod.' });
      return;
    }

    if (existing) {
      const { data, error } = await supabase
        .from('pod_inventory')
        .update({ quantity: parsed.data.quantity, flavor_name: parsed.data.flavor_name, updated_at: new Date().toISOString() })
        .eq('id', existing.id)
        .eq('user_id', userId)
        .select('id, flavor_name, quantity')
        .single();
      if (error) throw error;
      res.json(data);
      return;
    }

    const { data, error } = await supabase
      .from('pod_inventory')
      .insert({ user_id: userId, flavor_name: parsed.data.flavor_name, quantity: parsed.data.quantity })
      .select('id, flavor_name, quantity')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    console.error('PUT /api/inventory error:', err);
    res.status(500).json({ error: 'Impossibile aggiornare la scorta pod.' });
  }
});

app.delete('/api/inventory/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID non valido.' });
    return;
  }
  const { error } = await req.supabase!
    .from('pod_inventory')
    .delete()
    .eq('id', idCheck.data)
    .eq('user_id', req.user!.id);
  if (error) {
    res.status(500).json({ error: 'Impossibile rimuovere il gusto dalla scorta.' });
    return;
  }
  res.json({ ok: true });
});

// GET /api/history?q=search
app.get('/api/history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const supabase = req.supabase!;
  const searchQuery = typeof req.query.q === 'string' ? req.query.q : '';
  const fromDate = shiftDateKey(toRomeDateKey(), -370);

  try {
    const [waterRes, podRes, pods, notesMap, prefs] = await Promise.all([
      supabase
        .from('water_logs')
        .select('id, amount_ml, logged_at, local_date, note, client_request_id')
        .eq('user_id', user.id)
        .gte('local_date', fromDate),
      supabase
        .from('pod_logs')
        .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id')
        .eq('user_id', user.id)
        .gte('local_date', fromDate),
      fetchPodsSafe(supabase, user.id),
      fetchDailyNotesMap(supabase, user.id, fromDate),
      fetchUserPreferences(supabase, user.id),
    ]);

    if (waterRes.error) throw waterRes.error;
    if (podRes.error) throw podRes.error;

    const payload = buildHistoryPayload(
      (waterRes.data ?? []) as WaterLog[],
      (podRes.data ?? []) as PodLog[],
      pods,
      notesMap,
      prefs.daily_goal_ml,
      searchQuery
    );
    res.json(payload);
  } catch (err) {
    console.error('GET /api/history error:', err);
    res.status(500).json({ error: 'Impossibile caricare lo storico giornaliero.' });
  }
});

// GET /api/history/:date
app.get('/api/history/:date', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const dateKey = req.params.date;
  if (!isValidDateKey(dateKey)) {
    res.status(400).json({ error: 'Data non valida (usa formato YYYY-MM-DD).' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;

  try {
    const [waterRes, podRes, notesMap] = await Promise.all([
      supabase
        .from('water_logs')
        .select('id, amount_ml, logged_at, local_date, note, client_request_id')
        .eq('user_id', user.id)
        .eq('local_date', dateKey)
        .order('logged_at', { ascending: false }),
      supabase
        .from('pod_logs')
        .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id, pods(name)')
        .eq('user_id', user.id)
        .eq('local_date', dateKey)
        .order('logged_at', { ascending: false }),
      fetchDailyNotesMap(supabase, user.id, dateKey),
    ]);

    if (waterRes.error) throw waterRes.error;
    if (podRes.error) throw podRes.error;

    const waterLogs = (waterRes.data ?? []) as WaterLog[];
    const podLogs = (podRes.data ?? []).map((row) => {
      const joinedPod = row.pods as unknown as { name?: string } | null;
      return {
        id: row.id,
        pod_id: row.pod_id,
        pod_name: joinedPod?.name ?? 'Pod Air Up',
        amount_ml: row.amount_ml,
        logged_at: row.logged_at,
        local_date: row.local_date,
        note: row.note,
        client_request_id: row.client_request_id,
      } satisfies PodLog;
    });

    res.json({
      local_date: dateKey,
      water_ml: sumAmounts(waterLogs),
      pod_ml: sumAmounts(podLogs),
      daily_note: notesMap.get(dateKey) ?? null,
      water_logs: waterLogs,
      pod_logs: podLogs,
    });
  } catch (err) {
    console.error('GET /api/history/:date error:', err);
    res.status(500).json({ error: 'Impossibile caricare il dettaglio della giornata.' });
  }
});

// DELETE /api/account (safely removes all personal data and auth user via RPC)
app.delete('/api/account', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const confirmation = typeof req.body?.confirmation === 'string' ? req.body.confirmation.trim() : '';
  if (confirmation !== 'ELIMINA') {
    res.status(400).json({ error: 'Scrivi esattamente ELIMINA per confermare la cancellazione.' });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;

  try {
    // Delete app data explicitly first
    await supabase.from('pod_logs').delete().eq('user_id', userId);
    await supabase.from('water_logs').delete().eq('user_id', userId);
    await supabase.from('pods').delete().eq('user_id', userId);
    const dn = await supabase.from('daily_notes').delete().eq('user_id', userId);
    if (dn.error && !isMissingSchemaError(dn.error)) throw dn.error;
    const inv = await supabase.from('pod_inventory').delete().eq('user_id', userId);
    if (inv.error && !isMissingSchemaError(inv.error)) throw inv.error;

    const rpc = await supabase.rpc('delete_my_account');
    if (rpc.error && !isMissingSchemaError(rpc.error)) {
      throw rpc.error;
    }

    res.json({ ok: true, auth_user_deleted: !rpc.error });
  } catch (err) {
    console.error('DELETE /api/account error:', err);
    res.status(500).json({ error: 'Impossibile completare l’eliminazione dell’account.' });
  }
});

// Export endpoint unused; fallback JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API non trovato.' });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err.message === 'Origine non autorizzata da CORS') {
    res.status(403).json({ error: 'Origine non autorizzata.' });
    return;
  }
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'Errore interno del server.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    const indexPath = path.resolve(distDir, 'index.html');
    const altDistDir = path.resolve(__dirname, 'dist');
    const staticDir = fs.existsSync(indexPath) ? distDir : altDistDir;

    if (fs.existsSync(path.join(staticDir, 'index.html'))) {
      app.use(express.static(staticDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(staticDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quanto bevo? server avviato su porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Errore avvio server:', err);
  process.exit(1);
});
