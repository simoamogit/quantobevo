import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { LoginView } from './components/LoginView';
import { TodayView } from './components/TodayView';
import { HistoryView } from './components/HistoryView';
import { PodsView } from './components/PodsView';
import { SettingsView } from './components/SettingsView';
import {
  AmountModal,
  ChangePodModal,
  ConfirmDeleteModal,
  DayDetailModal,
  RenamePodModal,
} from './components/Modals';
import { getSupabaseClient, isSupabaseConfigured } from './services/supabase';
import {
  clearOfflineQueue,
  enqueueOfflineAction,
  flushOfflineQueue,
  getOfflineQueue,
  localTrackerClient,
  remoteTrackerClient,
  setSlowServerListener,
  type PodsPayload,
} from './services/dataClient';
import { generateClientId } from './utils/tracker';
import { formatMl } from './utils/validation';
import { buildRomeTimestamp, getRomeTimeHHmm, shiftDateKey, toRomeDateKey } from './utils/romeDate';
import {
  DEFAULT_PREFERENCES,
  type AppTab,
  type AuthUser,
  type DayDetail,
  type HistoryPayload,
  type PodLog,
  type PodSummary,
  type TodayState,
  type UserPreferences,
  type WaterLog,
} from './types';

const THEME_STORAGE_KEY = 'quanto_bevo_theme';
const LOCAL_SESSION_KEY = 'quanto_bevo_local_active';

type ActiveModal =
  | { type: 'add-water'; dateKey: string; fromDayDetail?: boolean }
  | { type: 'add-pod'; dateKey: string; fromDayDetail?: boolean }
  | { type: 'edit-water'; log: WaterLog; fromDayDetail?: boolean }
  | { type: 'edit-pod'; log: PodLog; fromDayDetail?: boolean }
  | { type: 'delete-water'; log: WaterLog; fromDayDetail?: boolean }
  | { type: 'delete-pod'; log: PodLog; fromDayDetail?: boolean }
  | { type: 'delete-pod-record'; pod: PodSummary }
  | { type: 'change-pod' }
  | { type: 'rename-pod'; pod: PodSummary }
  | { type: 'day-detail'; dateKey: string }
  | null;

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
  undoAction?: () => Promise<void>;
}

const LOCAL_USER: AuthUser = {
  id: 'local',
  email: 'Locale',
  name: 'Modalità locale',
  mode: 'local',
};

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('oggi');
  const [selectedDate, setSelectedDate] = useState<string>(() => toRomeDateKey());
  const [todayState, setTodayState] = useState<TodayState | null>(null);
  const [todayLoading, setTodayLoading] = useState(false);
  const [todayError, setTodayError] = useState<string | null>(null);

  const [historyData, setHistoryData] = useState<HistoryPayload | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [podsData, setPodsData] = useState<PodsPayload | null>(null);
  const [podsLoading, setPodsLoading] = useState(false);
  const [podsError, setPodsError] = useState<string | null>(null);

  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);

  const [dayDetail, setDayDetail] = useState<DayDetail | null>(null);
  const [dayDetailDate, setDayDetailDate] = useState<string | null>(null);
  const [dayDetailLoading, setDayDetailLoading] = useState(false);
  const [dayDetailError, setDayDetailError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => getOfflineQueue().length);
  const [isSlowServer, setIsSlowServer] = useState(false);

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const client = useMemo(
    () => (user?.mode === 'supabase' ? remoteTrackerClient : localTrackerClient),
    [user?.mode]
  );

  const showToast = useCallback(
    (text: string, tone: 'success' | 'error' = 'success', undoAction?: () => Promise<void>) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), text, tone, undoAction });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, undoAction ? 4500 : 2800);
    },
    []
  );

  // Listen to slow server wake-up (Render free tier > 3.2s)
  useEffect(() => {
    setSlowServerListener((slow) => setIsSlowServer(slow));
    return () => setSlowServerListener(null);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Initialize Supabase session or local mode
  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabaseClient();

    if (!supabase) {
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart') === '1';
      let savedLocal = false;
      try {
        savedLocal = localStorage.getItem(LOCAL_SESSION_KEY) === '1';
      } catch {
        savedLocal = false;
      }
      if (!cancelled) {
        if (autostart || savedLocal) {
          setUser(LOCAL_USER);
        }
        setAuthReady(true);
      }
      return;
    }

    supabase.auth.getSession().then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        setAuthError('Impossibile verificare la sessione corrente.');
      } else if (data.session?.user) {
        const u = data.session.user;
        setUser({
          id: u.id,
          email: u.email ?? '',
          name:
            (u.user_metadata?.full_name as string | undefined) ||
            (u.user_metadata?.name as string | undefined) ||
            u.email ||
            'Utente',
          avatar_url: (u.user_metadata?.avatar_url as string | undefined) ?? null,
          mode: 'supabase',
        });
      }
      setAuthReady(true);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      if (session?.user) {
        const u = session.user;
        setUser({
          id: u.id,
          email: u.email ?? '',
          name:
            (u.user_metadata?.full_name as string | undefined) ||
            (u.user_metadata?.name as string | undefined) ||
            u.email ||
            'Utente',
          avatar_url: (u.user_metadata?.avatar_url as string | undefined) ?? null,
          mode: 'supabase',
        });
      } else {
        setUser(null);
        setTodayState(null);
        setHistoryData(null);
        setPodsData(null);
      }
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const loadToday = useCallback(
    async (dateOverride?: string) => {
      if (!user) return;
      const target = dateOverride ?? selectedDate;
      setTodayLoading(true);
      setTodayError(null);
      try {
        const data = await client.getTodayState(target);
        setTodayState(data);
        setPreferences(data.preferences);
      } catch (err) {
        setTodayError(err instanceof Error ? err.message : 'Errore nel caricamento dei dati giornalieri.');
      } finally {
        setTodayLoading(false);
      }
    },
    [client, user, selectedDate]
  );

  const loadHistory = useCallback(
    async (queryOverride?: string) => {
      if (!user) return;
      const q = queryOverride ?? historySearch;
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const data = await client.getHistory(q);
        setHistoryData(data);
      } catch (err) {
        setHistoryError(err instanceof Error ? err.message : 'Errore nel caricamento dello storico.');
      } finally {
        setHistoryLoading(false);
      }
    },
    [client, user, historySearch]
  );

  const loadPods = useCallback(async () => {
    if (!user) return;
    setPodsLoading(true);
    setPodsError(null);
    try {
      const data = await client.getPods();
      setPodsData(data);
    } catch (err) {
      setPodsError(err instanceof Error ? err.message : 'Errore nel caricamento dei pod.');
    } finally {
      setPodsLoading(false);
    }
  }, [client, user]);

  const loadPreferences = useCallback(async () => {
    if (!user) return;
    try {
      const prefs = await client.getPreferences();
      setPreferences(prefs);
    } catch {
      // silent fallback
    }
  }, [client, user]);

  const refreshDayDetail = useCallback(
    async (dateKey: string) => {
      setDayDetailDate(dateKey);
      setDayDetailError(null);
      setDayDetailLoading(true);
      try {
        const detail = await client.getDayDetail(dateKey);
        setDayDetail(detail);
      } catch (err) {
        setDayDetailError(err instanceof Error ? err.message : 'Impossibile caricare la giornata.');
      } finally {
        setDayDetailLoading(false);
      }
    },
    [client]
  );

  // Sync offline queue automatically when returning online
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (user?.mode === 'supabase') {
        void flushOfflineQueue().then((synced) => {
          setPendingSyncCount(getOfflineQueue().length);
          if (synced > 0) {
            showToast(
              synced === 1
                ? '1 azione offline sincronizzata'
                : `${synced} azioni offline sincronizzate`
            );
            void loadToday();
            if (activeTab === 'storico') void loadHistory();
            if (activeTab === 'pod') void loadPods();
          }
        });
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [user?.mode, activeTab, loadToday, loadHistory, loadPods, showToast]);

  // Load tab data when signed in or switching tabs
  useEffect(() => {
    if (!user) return;
    if (activeTab === 'oggi') {
      void loadToday();
    } else if (activeTab === 'storico') {
      void loadHistory();
    } else if (activeTab === 'pod') {
      void loadPods();
    } else if (activeTab === 'impostazioni') {
      void loadPreferences();
    }
  }, [user, activeTab, loadToday, loadHistory, loadPods, loadPreferences]);

  // Debounced history note search
  useEffect(() => {
    if (!user || activeTab !== 'storico') return;
    const id = window.setTimeout(() => {
      void loadHistory(historySearch);
    }, 220);
    return () => window.clearTimeout(id);
  }, [historySearch, activeTab, user, loadHistory]);

  // Refresh cleanly when Europe/Rome day changes while tab stays open
  useEffect(() => {
    if (!user) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const currentRomeDate = toRomeDateKey();
        if (selectedDate !== currentRomeDate && todayState?.local_date === shiftDateKey(currentRomeDate, -1)) {
          // keep user's intentional past-day selection unless they were on "today"
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [user, selectedDate, todayState]);

  function translateAuthError(message: string): string {
    const lower = message.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'Email o password non corretti.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Conferma prima la tua email tramite il link che ti abbiamo inviato.';
    }
    if (lower.includes('user already registered') || lower.includes('already exists')) {
      return 'Esiste già un account con questa email. Prova ad accedere.';
    }
    if (lower.includes('password should be at least')) {
      return 'La password deve contenere almeno 6 caratteri.';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Troppi tentativi ravvicinati. Attendi qualche minuto e riprova.';
    }
    return message || 'Errore di autenticazione. Riprova.';
  }

  async function handleEmailSignIn(email: string, password: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } catch (err) {
      setAuthError(
        translateAuthError(err instanceof Error ? err.message : 'Impossibile effettuare l’accesso.')
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleEmailSignUp(email: string, password: string, name: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          ...(name ? { data: { full_name: name } } : {}),
        },
      });
      if (error) throw error;
      if (!data.session) {
        setAuthNotice(
          'Account creato. Controlla la tua email per confermare la registrazione prima di accedere.'
        );
      }
    } catch (err) {
      setAuthError(
        translateAuthError(err instanceof Error ? err.message : 'Impossibile completare la registrazione.')
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleResetPassword(email: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      setAuthNotice('Ti abbiamo inviato un’email con il link per reimpostare la password.');
    } catch (err) {
      setAuthError(
        translateAuthError(err instanceof Error ? err.message : 'Impossibile inviare il link di recupero.')
      );
    } finally {
      setAuthLoading(false);
    }
  }

  function handleEnterLocalMode() {
    try {
      localStorage.setItem(LOCAL_SESSION_KEY, '1');
    } catch {
      // ignore
    }
    setActiveTab('oggi');
    setUser(LOCAL_USER);
  }

  async function handleSignOut() {
    const supabase = getSupabaseClient();
    if (user?.mode === 'supabase' && supabase) {
      await supabase.auth.signOut();
    }
    try {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    } catch {
      // ignore
    }
    clearOfflineQueue();
    setPendingSyncCount(0);
    setUser(null);
    setTodayState(null);
    setHistoryData(null);
    setPodsData(null);
    setActiveModal(null);
    setActiveTab('oggi');
    setSelectedDate(toRomeDateKey());
  }

  function resolveTimestampForDate(dateKey: string): string {
    const todayKey = toRomeDateKey();
    if (dateKey === todayKey) return new Date().toISOString();
    return buildRomeTimestamp(dateKey, getRomeTimeHHmm(new Date().toISOString()));
  }

  async function handleAddWater(input: {
    amount_ml: number;
    note?: string | null;
    logged_at?: string;
    link_to_pod?: boolean;
    dateKey?: string;
    returnToDayDetail?: boolean;
  }) {
    const clientRequestId = generateClientId();
    const targetDate = input.dateKey ?? selectedDate;
    const loggedAt = input.logged_at ?? resolveTimestampForDate(targetDate);

    // Offline queue support for cloud accounts
    if (user?.mode === 'supabase' && !navigator.onLine) {
      enqueueOfflineAction({
        kind: 'add-water',
        payload: {
          amount_ml: input.amount_ml,
          note: input.note ?? null,
          logged_at: loggedAt,
          client_request_id: clientRequestId,
          link_to_pod: input.link_to_pod,
        },
      });
      setPendingSyncCount(getOfflineQueue().length);
      showToast(`Salvato offline (+${formatMl(input.amount_ml)}). Verrà sincronizzato appena torni online.`);
      return;
    }

    setBusyAction('add-water');
    try {
      const created = await client.addWater({
        amount_ml: input.amount_ml,
        note: input.note ?? null,
        logged_at: loggedAt,
        client_request_id: clientRequestId,
        link_to_pod: input.link_to_pod,
      });
      await loadToday(selectedDate);
      if (input.returnToDayDetail && dayDetailDate) {
        await refreshDayDetail(dayDetailDate);
        await loadHistory();
      }
      showToast(
        input.link_to_pod
          ? `+${formatMl(input.amount_ml)} aggiunti ad acqua e pod`
          : `+${formatMl(input.amount_ml)} di acqua aggiunti`,
        'success',
        !input.link_to_pod
          ? async () => {
              await client.deleteWater(created.id);
              await loadToday(selectedDate);
              if (dayDetailDate) await refreshDayDetail(dayDetailDate);
              showToast('Registrazione annullata');
            }
          : undefined
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile aggiungere acqua.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddPodLog(input: {
    amount_ml: number;
    note?: string | null;
    logged_at?: string;
    dateKey?: string;
    returnToDayDetail?: boolean;
  }) {
    const clientRequestId = generateClientId();
    const targetDate = input.dateKey ?? selectedDate;
    const loggedAt = input.logged_at ?? resolveTimestampForDate(targetDate);

    if (user?.mode === 'supabase' && !navigator.onLine) {
      enqueueOfflineAction({
        kind: 'add-pod',
        payload: {
          amount_ml: input.amount_ml,
          note: input.note ?? null,
          logged_at: loggedAt,
          client_request_id: clientRequestId,
        },
      });
      setPendingSyncCount(getOfflineQueue().length);
      showToast(`Salvato offline (+${formatMl(input.amount_ml)} pod). Verrà sincronizzato appena torni online.`);
      return;
    }

    setBusyAction('add-pod');
    try {
      const created = await client.addPodLog({
        amount_ml: input.amount_ml,
        note: input.note ?? null,
        logged_at: loggedAt,
        client_request_id: clientRequestId,
      });
      await loadToday(selectedDate);
      if (input.returnToDayDetail && dayDetailDate) {
        await refreshDayDetail(dayDetailDate);
        await loadHistory();
      }
      showToast(`+${formatMl(input.amount_ml)} sul pod aggiunti`, 'success', async () => {
        await client.deletePodLog(created.id);
        await loadToday(selectedDate);
        if (dayDetailDate) await refreshDayDetail(dayDetailDate);
        showToast('Registrazione annullata');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile aggiornare il pod.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleChangePod(payload: {
    name: string | null;
    prev_rating: number | null;
    prev_note: string | null;
  }) {
    setBusyAction('change-pod');
    try {
      const next = await client.changePod(payload);
      await Promise.all([loadToday(selectedDate), loadPods()]);
      showToast(`Nuovo pod attivo: ${next.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile cambiare il pod.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUpdatePod(
    podId: string,
    payload: { name: string; rating: number | null; note: string | null }
  ) {
    await client.updatePod(podId, payload);
    await Promise.all([loadToday(selectedDate), loadPods()]);
    showToast('Dettagli pod aggiornati');
  }

  async function handleReopenPod(pod: PodSummary) {
    try {
      await client.reopenPod(pod.id);
      await Promise.all([loadToday(selectedDate), loadPods()]);
      showToast(`Pod riaperto: ${pod.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Impossibile riaprire il pod.', 'error');
    }
  }

  async function handleUpsertInventory(flavor_name: string, quantity: number) {
    try {
      await client.upsertInventory(flavor_name, quantity);
      await loadPods();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Impossibile aggiornare la scorta.', 'error');
    }
  }

  async function handleDeleteInventory(id: string) {
    try {
      await client.deleteInventory(id);
      await loadPods();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Impossibile rimuovere dalla scorta.', 'error');
    }
  }

  async function handleSaveDailyNote(dateKey: string, note: string) {
    try {
      await client.saveDailyNote(dateKey, note);
      await loadToday(selectedDate);
      if (dayDetailDate === dateKey) await refreshDayDetail(dateKey);
      if (activeTab === 'storico') await loadHistory();
      showToast('Nota salvata');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Impossibile salvare la nota.', 'error');
    }
  }

  async function handleSavePreferences(next: Partial<UserPreferences>) {
    const updated = await client.updatePreferences(next);
    setPreferences(updated);
    await loadToday(selectedDate);
    if (activeTab === 'pod') await loadPods();
    if (activeTab === 'storico') await loadHistory();
    showToast('Preferenze salvate');
    return updated;
  }

  async function handleChangePassword(newPassword: string) {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Funzione disponibile solo con account cloud.');
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(translateAuthError(error.message));
  }

  async function handleDeleteAccount(confirmation: string) {
    await client.deleteAccount(confirmation);
    await handleSignOut();
  }

  async function handleOpenDayDetail(dateKey: string) {
    setActiveModal({ type: 'day-detail', dateKey });
    setDayDetail(null);
    await refreshDayDetail(dateKey);
  }

  function handleShiftDate(deltaDays: number) {
    const todayKey = toRomeDateKey();
    const candidate = shiftDateKey(selectedDate, deltaDays);
    if (candidate > todayKey) return;
    setSelectedDate(candidate);
  }

  const flavorSuggestions = useMemo(() => {
    const names = [
      ...(podsData?.pods.map((p) => p.name) ?? []),
      ...(podsData?.inventory.map((i) => i.flavor_name) ?? []),
      ...(todayState?.all_pods_brief.map((p) => p.name) ?? []),
    ];
    return Array.from(new Set(names));
  }, [podsData, todayState]);

  const allPodsBrief = useMemo(() => {
    if (todayState?.all_pods_brief?.length) return todayState.all_pods_brief;
    return (podsData?.pods ?? []).map((p) => ({ id: p.id, name: p.name, is_active: p.is_active }));
  }, [todayState, podsData]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] dark:bg-[#0B1117] text-sm text-slate-500 dark:text-slate-400">
        Caricamento…
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        supabaseConfigured={isSupabaseConfigured}
        isLoading={authLoading}
        error={authError}
        notice={authNotice}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onClearMessages={() => {
          setAuthError(null);
          setAuthNotice(null);
        }}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onResetPassword={handleResetPassword}
        onEnterLocalMode={handleEnterLocalMode}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FA] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      <AppHeader
        activeTab={activeTab}
        onTabChange={setActiveTab}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        user={user}
        onSignOut={() => void handleSignOut()}
      />

      {/* Offline / Pending Sync / Render wake-up gentle banners */}
      {(!isOnline || pendingSyncCount > 0 || isSlowServer) && (
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-3 space-y-2">
          {!isOnline && (
            <div
              role="status"
              className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3.5 py-2 text-xs sm:text-sm text-amber-900 dark:text-amber-200"
            >
              Sei offline. Le nuove aggiunte verranno salvate sul dispositivo e inviate appena torna la connessione.
            </div>
          )}
          {isOnline && pendingSyncCount > 0 && (
            <div
              role="status"
              className="rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 px-3.5 py-2 text-xs sm:text-sm text-sky-900 dark:text-sky-200 flex items-center justify-between gap-2"
            >
              <span>
                {pendingSyncCount === 1
                  ? '1 registrazione in attesa di sincronizzazione.'
                  : `${pendingSyncCount} registrazioni in attesa di sincronizzazione.`}
              </span>
              <button
                type="button"
                onClick={() =>
                  void flushOfflineQueue().then((n) => {
                    setPendingSyncCount(getOfflineQueue().length);
                    if (n > 0) void loadToday();
                  })
                }
                className="font-semibold underline underline-offset-2 shrink-0"
              >
                Sincronizza
              </button>
            </div>
          )}
          {isSlowServer && (
            <div
              role="status"
              className="rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200"
            >
              Il server si sta risvegliando, attendi qualche secondo…
            </div>
          )}
        </div>
      )}

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 pb-24 md:pb-12">
        {activeTab === 'oggi' && (
          <>
            {todayLoading && !todayState ? (
              <div className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Caricamento dati giornalieri…
              </div>
            ) : todayError && !todayState ? (
              <div className="rounded-3xl bg-white dark:bg-[#111923] border border-rose-200 dark:border-rose-900/60 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <p className="text-sm text-rose-700 dark:text-rose-300">{todayError}</p>
                <button
                  type="button"
                  onClick={() => void loadToday()}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium"
                >
                  Riprova
                </button>
              </div>
            ) : todayState ? (
              <TodayView
                state={todayState}
                busyAction={busyAction}
                onShiftDate={handleShiftDate}
                onJumpToday={() => setSelectedDate(toRomeDateKey())}
                onQuickAddWater={(amount) => {
                  void handleAddWater({ amount_ml: amount }).catch(() => {});
                }}
                onQuickAddBottleBoth={() => {
                  void handleAddWater({
                    amount_ml: todayState.preferences.bottle_ml,
                    note: 'Borraccia Air Up',
                    link_to_pod: true,
                  }).catch(() => {});
                }}
                onQuickAddPod={(amount) => {
                  void handleAddPodLog({ amount_ml: amount }).catch(() => {});
                }}
                onOpenCustomWater={() => setActiveModal({ type: 'add-water', dateKey: selectedDate })}
                onOpenCustomPod={() => setActiveModal({ type: 'add-pod', dateKey: selectedDate })}
                onEditWater={(log) => setActiveModal({ type: 'edit-water', log })}
                onDeleteWater={(log) => setActiveModal({ type: 'delete-water', log })}
                onEditPod={(log) => setActiveModal({ type: 'edit-pod', log })}
                onDeletePod={(log) => setActiveModal({ type: 'delete-pod', log })}
                onOpenChangePod={() => setActiveModal({ type: 'change-pod' })}
                onOpenRenamePod={() => {
                  if (todayState.active_pod) {
                    setActiveModal({ type: 'rename-pod', pod: todayState.active_pod });
                  }
                }}
                onSaveDailyNote={(note) => handleSaveDailyNote(todayState.local_date, note)}
                onNavigateHistory={() => setActiveTab('storico')}
              />
            ) : null}
          </>
        )}

        {activeTab === 'storico' && (
          <HistoryView
            history={historyData}
            searchQuery={historySearch}
            onSearchChange={setHistorySearch}
            loading={historyLoading}
            error={historyError}
            onSelectDay={(dateKey) => void handleOpenDayDetail(dateKey)}
            onRetry={() => void loadHistory()}
          />
        )}

        {activeTab === 'pod' && (
          <PodsView
            pods={podsData?.pods ?? []}
            flavorStats={podsData?.flavor_stats ?? []}
            inventory={podsData?.inventory ?? []}
            podTargetMl={podsData?.pod_target_ml ?? preferences.pod_target_ml}
            loading={podsLoading}
            error={podsError}
            onOpenChangePod={() => setActiveModal({ type: 'change-pod' })}
            onOpenRenamePod={(pod) => setActiveModal({ type: 'rename-pod', pod })}
            onReopenPod={handleReopenPod}
            onDeletePod={(pod) => setActiveModal({ type: 'delete-pod-record', pod })}
            onUpsertInventory={handleUpsertInventory}
            onDeleteInventory={handleDeleteInventory}
            onRetry={() => void loadPods()}
          />
        )}

        {activeTab === 'impostazioni' && (
          <SettingsView
            user={user}
            preferences={preferences}
            onSavePreferences={handleSavePreferences}
            onChangePassword={handleChangePassword}
            onDeleteAccount={handleDeleteAccount}
            onSignOut={() => void handleSignOut()}
          />
        )}
      </main>

      {/* Live feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] animate-qb-fade-up"
        >
          <div
            className={`flex items-center gap-3 px-4 py-2.5 rounded-2xl shadow-lg border text-sm font-medium ${
              toast.tone === 'error'
                ? 'bg-rose-700 text-white border-rose-600'
                : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
            }`}
          >
            <span className="truncate">{toast.text}</span>
            {toast.undoAction && (
              <button
                type="button"
                onClick={() => {
                  const fn = toast.undoAction;
                  setToast(null);
                  if (fn) void fn().catch(() => showToast('Impossibile annullare.', 'error'));
                }}
                className="text-sky-300 dark:text-sky-700 font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                Annulla
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {activeModal?.type === 'add-water' && (
        <AmountModal
          mode="create"
          kind="water"
          dateKey={activeModal.dateKey}
          podName={todayState?.active_pod?.name}
          onClose={() => {
            if (activeModal.fromDayDetail && dayDetailDate) {
              setActiveModal({ type: 'day-detail', dateKey: dayDetailDate });
            } else {
              setActiveModal(null);
            }
          }}
          onSubmit={async ({ amount_ml, note, logged_at, link_to_pod }) => {
            await handleAddWater({
              amount_ml,
              note,
              logged_at,
              link_to_pod,
              dateKey: activeModal.dateKey,
              returnToDayDetail: activeModal.fromDayDetail,
            });
          }}
        />
      )}

      {activeModal?.type === 'add-pod' && (
        <AmountModal
          mode="create"
          kind="pod"
          dateKey={activeModal.dateKey}
          podName={todayState?.active_pod?.name}
          onClose={() => {
            if (activeModal.fromDayDetail && dayDetailDate) {
              setActiveModal({ type: 'day-detail', dateKey: dayDetailDate });
            } else {
              setActiveModal(null);
            }
          }}
          onSubmit={async ({ amount_ml, note, logged_at }) => {
            await handleAddPodLog({
              amount_ml,
              note,
              logged_at,
              dateKey: activeModal.dateKey,
              returnToDayDetail: activeModal.fromDayDetail,
            });
          }}
        />
      )}

      {activeModal?.type === 'edit-water' && (
        <AmountModal
          mode="edit"
          kind="water"
          dateKey={activeModal.log.local_date}
          initialAmount={activeModal.log.amount_ml}
          initialNote={activeModal.log.note}
          initialLoggedAt={activeModal.log.logged_at}
          onClose={() => {
            if (activeModal.fromDayDetail && dayDetailDate) {
              setActiveModal({ type: 'day-detail', dateKey: dayDetailDate });
            } else {
              setActiveModal(null);
            }
          }}
          onSubmit={async ({ amount_ml, note, logged_at }) => {
            await client.updateWater(activeModal.log.id, { amount_ml, note, logged_at });
            await loadToday(selectedDate);
            if (activeModal.fromDayDetail && dayDetailDate) {
              await refreshDayDetail(dayDetailDate);
              await loadHistory();
            }
            showToast('Registrazione acqua aggiornata');
          }}
        />
      )}

      {activeModal?.type === 'edit-pod' && (
        <AmountModal
          mode="edit"
          kind="pod"
          dateKey={activeModal.log.local_date}
          podName={activeModal.log.pod_name}
          initialAmount={activeModal.log.amount_ml}
          initialNote={activeModal.log.note}
          initialLoggedAt={activeModal.log.logged_at}
          initialPodId={activeModal.log.pod_id}
          allPods={allPodsBrief}
          onClose={() => {
            if (activeModal.fromDayDetail && dayDetailDate) {
              setActiveModal({ type: 'day-detail', dateKey: dayDetailDate });
            } else {
              setActiveModal(null);
            }
          }}
          onSubmit={async ({ amount_ml, note, logged_at, pod_id }) => {
            await client.updatePodLog(activeModal.log.id, { amount_ml, note, logged_at, pod_id });
            await loadToday(selectedDate);
            if (activeModal.fromDayDetail && dayDetailDate) {
              await refreshDayDetail(dayDetailDate);
              await loadHistory();
            }
            showToast('Registrazione pod aggiornata');
          }}
        />
      )}

      {activeModal?.type === 'delete-water' && (
        <ConfirmDeleteModal
          label={`${formatMl(activeModal.log.amount_ml)} di acqua`}
          onClose={() => {
            if (activeModal.fromDayDetail && dayDetailDate) {
              setActiveModal({ type: 'day-detail', dateKey: dayDetailDate });
            } else {
              setActiveModal(null);
            }
          }}
          onConfirm={async () => {
            await client.deleteWater(activeModal.log.id);
            await loadToday(selectedDate);
            if (activeModal.fromDayDetail && dayDetailDate) {
              await refreshDayDetail(dayDetailDate);
              await loadHistory();
            }
            showToast('Registrazione acqua eliminata');
          }}
        />
      )}

      {activeModal?.type === 'delete-pod' && (
        <ConfirmDeleteModal
          label={`${formatMl(activeModal.log.amount_ml)} sul pod`}
          onClose={() => {
            if (activeModal.fromDayDetail && dayDetailDate) {
              setActiveModal({ type: 'day-detail', dateKey: dayDetailDate });
            } else {
              setActiveModal(null);
            }
          }}
          onConfirm={async () => {
            await client.deletePodLog(activeModal.log.id);
            await loadToday(selectedDate);
            if (activeModal.fromDayDetail && dayDetailDate) {
              await refreshDayDetail(dayDetailDate);
              await loadHistory();
            }
            showToast('Registrazione pod eliminata');
          }}
        />
      )}

      {activeModal?.type === 'delete-pod-record' && (
        <ConfirmDeleteModal
          title="Elimina pod dallo storico"
          label={activeModal.pod.name}
          description={`Vuoi eliminare definitivamente "${activeModal.pod.name}" e le registrazioni associate a questo pod (${formatMl(activeModal.pod.total_ml)})?`}
          onClose={() => setActiveModal(null)}
          onConfirm={async () => {
            await client.deletePod(activeModal.pod.id);
            await Promise.all([loadToday(selectedDate), loadPods()]);
            showToast('Pod eliminato dallo storico');
          }}
        />
      )}

      {activeModal?.type === 'change-pod' && (
        <ChangePodModal
          currentPod={todayState?.active_pod ?? podsData?.pods.find((p) => p.is_active) ?? null}
          flavorSuggestions={flavorSuggestions}
          onClose={() => setActiveModal(null)}
          onConfirm={handleChangePod}
        />
      )}

      {activeModal?.type === 'rename-pod' && (
        <RenamePodModal
          pod={activeModal.pod}
          onClose={() => setActiveModal(null)}
          onConfirm={handleUpdatePod}
        />
      )}

      {activeModal?.type === 'day-detail' && (
        <DayDetailModal
          detail={dayDetail}
          loading={dayDetailLoading}
          error={dayDetailError}
          onClose={() => {
            setActiveModal(null);
            setDayDetailDate(null);
          }}
          onAddWaterForDay={(dateKey) =>
            setActiveModal({ type: 'add-water', dateKey, fromDayDetail: true })
          }
          onAddPodForDay={(dateKey) =>
            setActiveModal({ type: 'add-pod', dateKey, fromDayDetail: true })
          }
          onEditWater={(log) =>
            setActiveModal({ type: 'edit-water', log, fromDayDetail: true })
          }
          onDeleteWater={(log) =>
            setActiveModal({ type: 'delete-water', log, fromDayDetail: true })
          }
          onEditPod={(log) =>
            setActiveModal({ type: 'edit-pod', log, fromDayDetail: true })
          }
          onDeletePod={(log) =>
            setActiveModal({ type: 'delete-pod', log, fromDayDetail: true })
          }
          onSaveDailyNote={handleSaveDailyNote}
        />
      )}
    </div>
  );
}
