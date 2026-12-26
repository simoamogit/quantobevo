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
  updateLogSchema,
  updatePodSchema,
  uuidSchema,
} from './src/utils/validation.ts';
import { isValidDateKey, shiftDateKey, toRomeDateKey } from './src/utils/romeDate.ts';
import { buildDailySummaries, buildPodSummaries, sumAmounts } from './src/utils/tracker.ts';
import type { PodLog, PodRecord, WaterLog } from './src/types.ts';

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

async function ensureActivePod(supabase: SupabaseClient, userId: string): Promise<PodRecord> {
  const { data: existing, error } = await supabase
    .from('pods')
    .select('id, name, started_at, ended_at, is_active')
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw error;
  if (existing) return existing as PodRecord;

  const { count } = await supabase
    .from('pods')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  const fallbackName = `Pod Air Up #${(count ?? 0) + 1}`;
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
    // In case a concurrent request created the active pod
    const { data: retry, error: retryErr } = await supabase
      .from('pods')
      .select('id, name, started_at, ended_at, is_active')
      .eq('user_id', userId)
      .eq('is_active', true)
      .single();
    if (retryErr) throw insertError;
    return retry as PodRecord;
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
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    credentials: false,
    maxAge: 600,
  })
);

app.use(express.json({ limit: '64kb' }));

// Security headers on API responses
app.use('/api', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Public health check (no secrets leaked)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    configured: IS_SUPABASE_CONFIGURED,
    timezone: 'Europe/Rome',
  });
});

// GET /api/state?date=YYYY-MM-DD
app.get('/api/state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const supabase = req.supabase!;
  const requestedDate = typeof req.query.date === 'string' ? req.query.date : '';
  const targetDate = isValidDateKey(requestedDate) ? requestedDate : toRomeDateKey();

  try {
    const activePod = await ensureActivePod(supabase, user.id);

    const [waterRes, podDayRes, activePodLogsRes] = await Promise.all([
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
    ]);

    if (waterRes.error) throw waterRes.error;
    if (podDayRes.error) throw podDayRes.error;
    if (activePodLogsRes.error) throw activePodLogsRes.error;

    const waterLogs = (waterRes.data ?? []) as WaterLog[];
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
      }))
    )[0];

    res.json({
      local_date: targetDate,
      water_total_ml: sumAmounts(waterLogs),
      pod_today_ml: sumAmounts(podLogs),
      active_pod: activePodSummary,
      water_logs: waterLogs,
      pod_logs: podLogs,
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

    const { data, error } = await supabase
      .from('pod_logs')
      .insert({
        user_id: user.id,
        pod_id: activePod.id,
        amount_ml: parsed.data.amount_ml,
        note: parsed.data.note ?? null,
        logged_at: loggedAt,
        local_date: localDate,
        client_request_id: parsed.data.client_request_id ?? null,
      })
      .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id')
      .single();

    if (error) {
      if (error.code === '23505' && parsed.data.client_request_id) {
        const { data: existing } = await supabase
          .from('pod_logs')
          .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id')
          .eq('user_id', user.id)
          .eq('client_request_id', parsed.data.client_request_id)
          .maybeSingle();
        if (existing) {
          res.status(200).json({ ...existing, pod_name: activePod.name });
          return;
        }
      }
      throw error;
    }

    res.status(201).json({ ...data, pod_name: activePod.name });
  } catch (err) {
    console.error('POST /api/pod-logs error:', err);
    res.status(500).json({ error: 'Impossibile salvare il consumo del pod.' });
  }
});

// PATCH /api/pod-logs/:id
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

    const [podsRes, podLogsRes] = await Promise.all([
      supabase
        .from('pods')
        .select('id, name, started_at, ended_at, is_active')
        .eq('user_id', user.id)
        .order('started_at', { ascending: false }),
      supabase
        .from('pod_logs')
        .select('id, pod_id, amount_ml, logged_at, local_date, note, client_request_id')
        .eq('user_id', user.id),
    ]);

    if (podsRes.error) throw podsRes.error;
    if (podLogsRes.error) throw podLogsRes.error;

    const summaries = buildPodSummaries(
      (podsRes.data ?? []) as PodRecord[],
      (podLogsRes.data ?? []) as PodLog[]
    );
    res.json({ pods: summaries });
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
    const { data, error } = await supabase.rpc('change_active_pod', {
      p_name: parsed.data.name ?? null,
    });
    if (error) throw error;

    const newPod = data as PodRecord;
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

// PATCH /api/pods/:id
app.patch('/api/pods/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'ID pod non valido.' });
    return;
  }
  const parsed = updatePodSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Nome pod non valido.' });
    return;
  }

  const user = req.user!;
  const supabase = req.supabase!;

  try {
    const { data, error } = await supabase
      .from('pods')
      .update({ name: parsed.data.name })
      .eq('id', idCheck.data)
      .eq('user_id', user.id)
      .select('id, name, started_at, ended_at, is_active')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: 'Pod non trovato.' });
      return;
    }
    res.json(data);
  } catch (err) {
    console.error('PATCH /api/pods/:id error:', err);
    res.status(500).json({ error: 'Impossibile aggiornare il nome del pod.' });
  }
});

// GET /api/history?days=60
app.get('/api/history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const supabase = req.supabase!;
  const rawDays = Number(req.query.days);
  const daysLimit = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 365 ? Math.floor(rawDays) : 90;
  const fromDate = shiftDateKey(toRomeDateKey(), -daysLimit);

  try {
    const [waterRes, podRes] = await Promise.all([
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
    ]);

    if (waterRes.error) throw waterRes.error;
    if (podRes.error) throw podRes.error;

    const days = buildDailySummaries(
      (waterRes.data ?? []) as WaterLog[],
      (podRes.data ?? []) as PodLog[],
      daysLimit
    );
    res.json({ days });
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
    const [waterRes, podRes] = await Promise.all([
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
      water_logs: waterLogs,
      pod_logs: podLogs,
    });
  } catch (err) {
    console.error('GET /api/history/:date error:', err);
    res.status(500).json({ error: 'Impossibile caricare il dettaglio della giornata.' });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API non trovato.' });
});

// Error handler (including CORS rejections)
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
