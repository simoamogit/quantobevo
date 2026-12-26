import { ChevronLeft, ChevronRight, Droplets, Pencil, Plus, RefreshCw, Trash2, Wind } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { PodLog, TodayState, WaterLog } from '../types';
import {
  formatDurationIt,
  formatRomeDayHeading,
  formatRomeShortDate,
  formatRomeTime,
  toRomeDateKey,
} from '../utils/romeDate';
import { computeHourlyRhythm } from '../utils/tracker';
import { formatLiters, formatMl, MAX_DAILY_NOTE_LENGTH } from '../utils/validation';

interface TodayViewProps {
  state: TodayState;
  busyAction: string | null;
  onShiftDate: (deltaDays: number) => void;
  onJumpToday: () => void;
  onQuickAddWater: (amount: number) => void;
  onQuickAddBottleBoth: () => void;
  onQuickAddPod: (amount: number) => void;
  onOpenCustomWater: () => void;
  onOpenCustomPod: () => void;
  onEditWater: (log: WaterLog) => void;
  onDeleteWater: (log: WaterLog) => void;
  onEditPod: (log: PodLog) => void;
  onDeletePod: (log: PodLog) => void;
  onOpenChangePod: () => void;
  onOpenRenamePod: () => void;
  onSaveDailyNote: (note: string) => Promise<void>;
  onNavigateHistory: () => void;
}

export function TodayView({
  state,
  busyAction,
  onShiftDate,
  onJumpToday,
  onQuickAddWater,
  onQuickAddBottleBoth,
  onQuickAddPod,
  onOpenCustomWater,
  onOpenCustomPod,
  onEditWater,
  onDeleteWater,
  onEditPod,
  onDeletePod,
  onOpenChangePod,
  onOpenRenamePod,
  onSaveDailyNote,
  onNavigateHistory,
}: TodayViewProps) {
  const [mobileFilter, setMobileFilter] = useState<'acqua' | 'pod'>('acqua');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(state.daily_note ?? '');
  const [savingNote, setSavingNote] = useState(false);
  const [waterPulseKey, setWaterPulseKey] = useState(0);
  const [podPulseKey, setPodPulseKey] = useState(0);

  const prevWaterRef = useRef(state.water_total_ml);
  const prevPodRef = useRef(state.active_pod?.total_ml ?? 0);

  useEffect(() => {
    setNoteDraft(state.daily_note ?? '');
  }, [state.local_date, state.daily_note]);

  useEffect(() => {
    if (state.water_total_ml !== prevWaterRef.current) {
      prevWaterRef.current = state.water_total_ml;
      setWaterPulseKey((k) => k + 1);
    }
  }, [state.water_total_ml]);

  useEffect(() => {
    const nextPodTotal = state.active_pod?.total_ml ?? 0;
    if (nextPodTotal !== prevPodRef.current) {
      prevPodRef.current = nextPodTotal;
      setPodPulseKey((k) => k + 1);
    }
  }, [state.active_pod?.total_ml]);

  const activePod = state.active_pod;
  const prefs = state.preferences;
  const todayKey = toRomeDateKey();
  const isToday = state.local_date === todayKey;
  const quickAmounts = prefs.quick_amounts.length >= 2 ? prefs.quick_amounts.slice(0, 4) : [150, 250, 500, 750];

  // Goal calculations
  const goalMl = prefs.daily_goal_ml;
  const goalPct = goalMl > 0 ? Math.round((state.water_total_ml / goalMl) * 100) : 0;
  const goalBarWidth = Math.min(100, Math.max(0, goalPct));
  const remainingMl = Math.max(0, goalMl - state.water_total_ml);

  // Hourly rhythm indicator (shown for today)
  const rhythm = isToday
    ? computeHourlyRhythm(state.water_total_ml, goalMl, prefs.day_start_hour, prefs.day_end_hour)
    : null;

  // Pod target calculations
  const podTargetMl = prefs.pod_target_ml;
  const podConsumedMl = activePod?.total_ml ?? 0;
  const podPct = podTargetMl > 0 ? Math.min(100, Math.round((podConsumedMl / podTargetMl) * 100)) : 0;
  const podRemainingMl = Math.max(0, podTargetMl - podConsumedMl);
  const estDaysLeft = activePod?.estimated_days_left ?? null;

  async function handleNoteSubmit(e: FormEvent) {
    e.preventDefault();
    setSavingNote(true);
    try {
      await onSaveDailyNote(noteDraft);
      setNoteOpen(false);
    } finally {
      setSavingNote(false);
    }
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Page title + date switcher row */}
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onShiftDate(-1)}
            aria-label="Giorno precedente"
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight truncate">
              {formatRomeDayHeading(state.local_date)}
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
              {formatRomeShortDate(state.local_date)} · Europe/Rome
              {state.streak_days > 0 ? ` · Streak ${state.streak_days} g` : ''}
              {` · 7g: ${state.recent_7_days_goal_hits}/7`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onShiftDate(1)}
            disabled={isToday}
            aria-label="Giorno successivo"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 shrink-0"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!isToday && (
            <button
              type="button"
              onClick={onJumpToday}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Oggi
            </button>
          )}
          <button
            type="button"
            onClick={onNavigateHistory}
            className="hidden md:inline-flex items-center min-h-[40px] px-2 text-sm font-medium text-sky-700 dark:text-sky-400 hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg"
          >
            Vedi storico
          </button>
        </div>
      </div>

      {/* Two main independent trackers: Water & Active Air Up pod */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 items-stretch">
        {/* Card 1: Water */}
        <section
          aria-labelledby="water-section-title"
          className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-7 flex flex-col justify-between shadow-sm"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-400">
                  <Droplets className="w-[18px] h-[18px]" />
                </span>
                <h2
                  id="water-section-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {isToday ? 'Acqua bevuta oggi' : 'Acqua della giornata'}
                </h2>
              </div>
              <span className="text-xs font-sans tabular-nums text-slate-500 dark:text-slate-400">
                {formatLiters(state.water_total_ml)}
              </span>
            </div>

            <div className="mt-4 mb-5 sm:mt-5 sm:mb-6">
              <p
                key={waterPulseKey}
                data-testid="water-today-total"
                className={`inline-flex items-baseline gap-1.5 tracking-tight text-slate-900 dark:text-slate-50 origin-left ${
                  waterPulseKey > 0 ? 'animate-qb-pop' : ''
                }`}
              >
                <span className="text-4xl sm:text-5xl font-bold font-sans tabular-nums">
                  {Math.round(state.water_total_ml).toLocaleString('it-IT')}
                </span>
                <span className="text-xl sm:text-2xl font-medium text-slate-500 dark:text-slate-400">
                  ml
                </span>
              </p>

              {/* Goal progress bar + remaining + hourly rhythm */}
              <div className="mt-3 space-y-1.5">
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      remainingMl === 0 ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-sky-600 dark:bg-sky-400'
                    }`}
                    style={{ width: `${goalBarWidth}%` }}
                  />
                </div>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-sans tabular-nums">
                  {goalPct}% di {formatMl(goalMl)}
                  {' · '}
                  {remainingMl === 0 ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Obiettivo raggiunto</span>
                  ) : (
                    `Mancano ${formatMl(remainingMl)}`
                  )}
                  {rhythm && rhythm.elapsedHours >= 0.5 && state.water_total_ml > 0 && (
                    <>
                      {' · '}
                      <span>{rhythm.mlPerHour} ml/ora</span>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {/* 1-tap Air Up bottle (water + pod together) */}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onQuickAddBottleBoth}
              aria-label={`Aggiungi borraccia Air Up da ${prefs.bottle_ml} ml sia ad acqua che al pod`}
              className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <Droplets className="w-4 h-4 text-sky-300 dark:text-sky-600" />
              <span>Borraccia Air Up (+{prefs.bottle_ml} ml)</span>
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {quickAmounts.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onQuickAddWater(amount)}
                  aria-label={`Aggiungi ${amount} ml di acqua`}
                  className="min-h-[44px] sm:min-h-[46px] px-2 rounded-xl bg-sky-50 hover:bg-sky-100 active:scale-[0.98] dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-200 tabular-nums text-sm font-semibold transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 whitespace-nowrap"
                >
                  +{amount} <span className="font-normal opacity-80">ml</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onOpenCustomWater}
              className="w-full min-h-[44px] px-4 rounded-xl bg-sky-700 hover:bg-sky-800 active:scale-[0.99] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <Plus className="w-4 h-4" />
              <span>Quantità acqua personalizzata</span>
            </button>
          </div>
        </section>

        {/* Card 2: Current Air Up pod (independent counter) */}
        <section
          aria-labelledby="pod-section-title"
          className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-7 flex flex-col justify-between shadow-sm"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-400">
                  <Wind className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="pod-section-title"
                    className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
                  >
                    {activePod ? activePod.name : 'Pod Air Up attuale'}
                  </h2>
                </div>
              </div>
              {activePod && (
                <button
                  type="button"
                  onClick={onOpenRenamePod}
                  aria-label="Modifica dettagli pod attivo"
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="mt-4 mb-5 sm:mt-5 sm:mb-6">
              <p
                key={podPulseKey}
                data-testid="pod-active-total"
                className={`inline-flex items-baseline gap-1.5 tracking-tight text-slate-900 dark:text-slate-50 origin-left ${
                  podPulseKey > 0 ? 'animate-qb-pop' : ''
                }`}
              >
                <span className="text-4xl sm:text-5xl font-bold font-sans tabular-nums">
                  {Math.round(podConsumedMl).toLocaleString('it-IT')}
                </span>
                <span className="text-xl sm:text-2xl font-medium text-slate-500 dark:text-slate-400">
                  ml
                </span>
              </p>

              {/* Pod target progress bar + estimated days left */}
              <div className="mt-3 space-y-1.5">
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      podRemainingMl === 0 ? 'bg-amber-500 dark:bg-amber-400' : 'bg-teal-600 dark:bg-teal-400'
                    }`}
                    style={{ width: `${podPct}%` }}
                  />
                </div>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-sans tabular-nums">
                  {isToday ? 'Oggi' : 'Giorno'}: {formatMl(state.pod_today_ml)}
                  {' · '}
                  {activePod ? formatDurationIt(activePod.duration_hours) : '—'}
                  {estDaysLeft !== null && (
                    <>
                      {' · '}
                      {estDaysLeft === 0
                        ? 'Soglia raggiunta'
                        : `~${estDaysLeft.toLocaleString('it-IT')} g rimasti`}
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {quickAmounts.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onQuickAddPod(amount)}
                  aria-label={`Aggiungi ${amount} ml al pod Air Up`}
                  className="min-h-[44px] sm:min-h-[46px] px-2 rounded-xl bg-teal-50 hover:bg-teal-100 active:scale-[0.98] dark:bg-teal-950/50 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-200 tabular-nums text-sm font-semibold transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 whitespace-nowrap"
                >
                  +{amount} <span className="font-normal opacity-80">ml</span>
                </button>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onOpenCustomPod}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Personalizza pod</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onOpenChangePod}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Cambia pod</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Subtle daily note bar */}
      <div className="border-y border-slate-200/80 dark:border-slate-800 py-3">
        {noteOpen ? (
          <form onSubmit={(e) => void handleNoteSubmit(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              autoFocus
              maxLength={MAX_DAILY_NOTE_LENGTH}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Es. giornata calda, allenamento serale…"
              aria-label="Nota della giornata"
              className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#111923] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNoteDraft(state.daily_note ?? '');
                  setNoteOpen(false);
                }}
                className="min-h-[42px] px-3 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={savingNote}
                className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold disabled:opacity-60"
              >
                {savingNote ? 'Salvo…' : 'Salva'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-300 truncate">
              {state.daily_note ? (
                <>
                  <span className="text-slate-400 dark:text-slate-500 mr-1.5">Nota:</span>
                  {state.daily_note}
                </>
              ) : (
                <span className="text-slate-400 dark:text-slate-500">
                  Nessuna nota per questa giornata
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="min-h-[36px] px-2.5 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              {state.daily_note ? 'Modifica nota' : '+ Aggiungi nota'}
            </button>
          </div>
        )}
      </div>

      {/* Selected day's entries */}
      <section aria-labelledby="entries-section-title" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="entries-section-title"
            className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          >
            {isToday ? 'Registrazioni di oggi' : `Registrazioni · ${formatRomeShortDate(state.local_date)}`}
          </h2>

          {/* Mobile segmented filter to keep scrolling concise */}
          <div className="lg:hidden flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl">
            <button
              type="button"
              onClick={() => setMobileFilter('acqua')}
              className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mobileFilter === 'acqua'
                  ? 'bg-white dark:bg-[#111923] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Acqua ({state.water_logs.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileFilter('pod')}
              className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mobileFilter === 'pod'
                  ? 'bg-white dark:bg-[#111923] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Pod ({state.pod_logs.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Water logs column */}
          <div className={mobileFilter === 'acqua' ? 'block' : 'hidden lg:block'}>
            <p className="hidden lg:block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Acqua · {state.water_logs.length}
            </p>
            <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
              {state.water_logs.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Usa i pulsanti qui sopra per aggiungere acqua.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80" data-testid="water-log-list">
                  {state.water_logs.map((log) => (
                    <li
                      key={log.id}
                      className="min-h-[60px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-base font-sans tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatMl(log.amount_ml)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {formatRomeTime(log.logged_at)}
                          {log.note ? ` · ${log.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditWater(log)}
                          aria-label={`Modifica acqua ${formatMl(log.amount_ml)}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteWater(log)}
                          aria-label={`Elimina acqua ${formatMl(log.amount_ml)}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Pod logs column */}
          <div className={mobileFilter === 'pod' ? 'block' : 'hidden lg:block'}>
            <p className="hidden lg:block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Pod Air Up · {state.pod_logs.length}
            </p>
            <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
              {state.pod_logs.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Nessun ml registrato sul pod in questa giornata.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80" data-testid="pod-log-list">
                  {state.pod_logs.map((log) => (
                    <li
                      key={log.id}
                      className="min-h-[60px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-base font-sans tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatMl(log.amount_ml)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {formatRomeTime(log.logged_at)}
                          {log.pod_name ? ` · ${log.pod_name}` : ''}
                          {log.note ? ` · ${log.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditPod(log)}
                          aria-label={`Modifica pod ${formatMl(log.amount_ml)}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePod(log)}
                          aria-label={`Elimina pod ${formatMl(log.amount_ml)}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
