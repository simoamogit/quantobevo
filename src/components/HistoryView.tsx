import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Droplets, Search, Wind } from 'lucide-react';
import type { HistoryPayload } from '../types';
import {
  formatRomeDayHeading,
  formatRomeMonthHeading,
  formatRomeShortDate,
  formatRomeWeekdayShort,
  toRomeDateKey,
} from '../utils/romeDate';
import { formatLiters, formatMl } from '../utils/validation';

interface HistoryViewProps {
  history: HistoryPayload | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  loading: boolean;
  error: string | null;
  onSelectDay: (dateKey: string) => void;
  onRetry: () => void;
}

const WEEKDAYS_IT = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

export function HistoryView({
  history,
  searchQuery,
  onSearchChange,
  loading,
  error,
  onSelectDay,
  onRetry,
}: HistoryViewProps) {
  const [viewMode, setViewMode] = useState<'lista' | 'calendario'>('lista');
  const todayKey = toRomeDateKey();
  const [calYear, setCalYear] = useState(() => Number(todayKey.slice(0, 4)));
  const [calMonth0, setCalMonth0] = useState(() => Number(todayKey.slice(5, 7)) - 1);

  const days = history?.days ?? [];
  const recent7 = history?.recent_7_days ?? [];
  const goalMl = history?.daily_goal_ml ?? 2000;
  const maxBarMl = Math.max(goalMl, ...recent7.map((d) => Math.max(d.water_ml, d.pod_ml)), 500);

  const dayMap = useMemo(() => {
    const map = new Map<string, (typeof days)[number]>();
    for (const d of days) map.set(d.local_date, d);
    return map;
  }, [days]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(calYear, calMonth0, 1));
    const daysInMonth = new Date(Date.UTC(calYear, calMonth0 + 1, 0)).getUTCDate();
    // Monday = 0 ... Sunday = 6
    const startOffset = (firstDay.getUTCDay() + 6) % 7;
    const cells: Array<{ dateKey: string; dayNum: number } | null> = [];
    for (let i = 0; i < startOffset; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = `${calYear}-${String(calMonth0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateKey, dayNum: d });
    }
    return cells;
  }, [calYear, calMonth0]);

  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(calYear, calMonth0 + delta, 15));
    setCalYear(next.getUTCFullYear());
    setCalMonth0(next.getUTCMonth());
  }

  function getCellIntensityClass(waterMl: number): string {
    if (waterMl <= 0) return 'bg-slate-50 dark:bg-slate-900/40 text-slate-600 dark:text-slate-400';
    const ratio = waterMl / Math.max(1, goalMl);
    if (ratio >= 1) return 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950';
    if (ratio >= 0.7) return 'bg-sky-200 text-sky-950 dark:bg-sky-800/80 dark:text-sky-100';
    if (ratio >= 0.35) return 'bg-sky-100 text-sky-900 dark:bg-sky-950/80 dark:text-sky-200';
    return 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300';
  }

  const monthDiffAvg =
    history && history.prev_month_avg_ml > 0
      ? history.current_month_avg_ml - history.prev_month_avg_ml
      : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Storico e andamento
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Grafico settimanale, calendario mensile, medie e ricerca nelle note.
          </p>
        </div>

        {/* View switch: Lista | Calendario */}
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('lista')}
            className={`min-h-[38px] px-3.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
              viewMode === 'lista'
                ? 'bg-white dark:bg-[#111923] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendario')}
            className={`min-h-[38px] px-3.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
              viewMode === 'calendario'
                ? 'bg-white dark:bg-[#111923] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Calendario
          </button>
        </div>
      </div>

      {/* Compact key stats strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 border-y border-slate-200 dark:border-slate-800 py-5">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Media mese corrente
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-sans tabular-nums text-slate-900 dark:text-slate-50">
            {formatMl(history?.current_month_avg_ml ?? 0)}
          </p>
          {monthDiffAvg !== null && (
            <p className="text-xs text-slate-500 dark:text-slate-400 font-sans tabular-nums">
              {monthDiffAvg >= 0 ? '+' : ''}
              {formatMl(monthDiffAvg)} vs mese prec.
            </p>
          )}
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Totale anno
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-sans tabular-nums text-sky-700 dark:text-sky-400">
            {formatLiters(history?.year_water_ml ?? 0)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-sans tabular-nums">
            Pod: {formatLiters(history?.year_pod_ml ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Giorno migliore
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-sans tabular-nums text-slate-900 dark:text-slate-50">
            {history?.best_day ? formatMl(history.best_day.water_ml) : '—'}
          </p>
          {history?.best_day && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatRomeShortDate(history.best_day.local_date)}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Serie obiettivo
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-sans tabular-nums text-teal-700 dark:text-teal-400">
            {history?.streak_days ?? 0} {(history?.streak_days ?? 0) === 1 ? 'giorno' : 'giorni'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-sans tabular-nums">
            Soglia: {formatMl(goalMl)}
          </p>
        </div>
      </div>

      {/* 7-day minimal bar chart */}
      {recent7.length > 0 && (
        <section
          aria-labelledby="weekly-chart-heading"
          className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-4 mb-5">
            <h2 id="weekly-chart-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ultimi 7 giorni
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-block w-2 h-2 rounded-sm bg-sky-600 dark:bg-sky-400 mr-1 align-middle" />
              Acqua
              <span className="mx-2">·</span>
              <span className="inline-block w-2 h-2 rounded-sm bg-teal-600 dark:bg-teal-400 mr-1 align-middle" />
              Pod
            </p>
          </div>
          <div className="grid grid-cols-7 gap-2 sm:gap-4 h-40 items-end">
            {recent7.map((d) => {
              const wHeight = d.water_ml > 0 ? Math.max(4, Math.round((d.water_ml / maxBarMl) * 100)) : 0;
              const pHeight = d.pod_ml > 0 ? Math.max(4, Math.round((d.pod_ml / maxBarMl) * 100)) : 0;
              return (
                <button
                  key={d.local_date}
                  type="button"
                  onClick={() => onSelectDay(d.local_date)}
                  title={`${formatRomeShortDate(d.local_date)}: acqua ${formatMl(d.water_ml)}, pod ${formatMl(d.pod_ml)}`}
                  className="h-full flex flex-col justify-end items-center gap-1.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg"
                >
                  <div className="w-full flex-1 flex items-end justify-center gap-1 px-0.5">
                    <div
                      className="w-2.5 sm:w-4 rounded-t-md bg-sky-600/90 dark:bg-sky-400/90 group-hover:bg-sky-700 transition-all"
                      style={{ height: `${wHeight}%` }}
                    />
                    <div
                      className="w-2.5 sm:w-4 rounded-t-md bg-teal-600/85 dark:bg-teal-400/85 group-hover:bg-teal-700 transition-all"
                      style={{ height: `${pHeight}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-100">
                    {formatRomeWeekdayShort(d.local_date)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search across all notes */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Cerca nelle note giornaliere, acqua o pod…"
          aria-label="Cerca nelle note"
          className="w-full min-h-[46px] pl-10 pr-4 rounded-2xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
      </div>

      {/* Matching notes results when searching */}
      {searchQuery.trim() && history && (
        <section aria-labelledby="search-results-heading" className="space-y-3">
          <h2 id="search-results-heading" className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Risultati per “{searchQuery.trim()}” ({history.notes_matches.length})
          </h2>
          <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
            {history.notes_matches.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                Nessuna nota trovata con questa ricerca.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {history.notes_matches.map((m, idx) => (
                  <li key={`${m.kind}-${m.local_date}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => onSelectDay(m.local_date)}
                      className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {m.note}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatRomeShortDate(m.local_date)} ·{' '}
                          {m.kind === 'day' ? 'Nota del giorno' : m.kind === 'water' ? 'Acqua' : `Pod ${m.pod_name ?? ''}`}
                        </p>
                      </div>
                      {typeof m.amount_ml === 'number' && (
                        <span className="text-sm font-sans tabular-nums font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                          {formatMl(m.amount_ml)}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Caricamento storico…
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-rose-200 dark:border-rose-900/60 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium whitespace-nowrap"
          >
            Riprova
          </button>
        </div>
      ) : viewMode === 'calendario' ? (
        <section className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Mese precedente"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
              {formatRomeMonthHeading(calYear, calMonth0)}
            </h2>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Mese successivo"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center">
            {WEEKDAYS_IT.map((wd) => (
              <span key={wd} className="text-[11px] font-medium text-slate-500 dark:text-slate-400 py-1">
                {wd}
              </span>
            ))}
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} />;
              const day = dayMap.get(cell.dateKey);
              const w = day?.water_ml ?? 0;
              const isTodayCell = cell.dateKey === todayKey;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => onSelectDay(cell.dateKey)}
                  aria-label={`${cell.dayNum}: acqua ${formatMl(w)}`}
                  className={`min-h-[46px] sm:min-h-[56px] rounded-xl p-1 flex flex-col items-center justify-center transition-transform active:scale-95 ${getCellIntensityClass(w)} ${
                    isTodayCell ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-1 dark:ring-offset-[#111923]' : ''
                  }`}
                >
                  <span className="text-xs sm:text-sm font-semibold font-sans tabular-nums">
                    {cell.dayNum}
                  </span>
                  {w > 0 && (
                    <span className="hidden sm:block text-[10px] font-sans tabular-nums opacity-85">
                      {(w / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })}L
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      ) : days.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Nessuna giornata salvata finora. Le tue registrazioni appariranno qui automaticamente.
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
          <div className="hidden sm:grid grid-cols-12 px-5 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="col-span-5">Giorno</span>
            <span className="col-span-3 text-right">Acqua</span>
            <span className="col-span-3 text-right">Pod Air Up</span>
            <span className="col-span-1" aria-hidden="true" />
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80" data-testid="history-day-list">
            {days.map((day) => (
              <li key={day.local_date}>
                <button
                  type="button"
                  onClick={() => onSelectDay(day.local_date)}
                  className="w-full min-h-[64px] px-4 sm:px-5 py-3 grid grid-cols-12 items-center gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500"
                >
                  <div className="col-span-6 sm:col-span-5 min-w-0">
                    <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {formatRomeDayHeading(day.local_date)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {formatRomeShortDate(day.local_date)}
                      {day.daily_note ? ` · ${day.daily_note}` : ''}
                    </p>
                  </div>

                  <div className="col-span-5 sm:col-span-6 flex flex-col sm:grid sm:grid-cols-2 items-end sm:items-center gap-0.5 sm:gap-2">
                    <span className="text-sm sm:text-base font-sans tabular-nums font-semibold text-sky-700 dark:text-sky-400 sm:text-right inline-flex items-center justify-end gap-1">
                      <Droplets className="w-3.5 h-3.5 hidden sm:inline opacity-60" />
                      {formatMl(day.water_ml)}
                    </span>
                    <span className="text-xs sm:text-base font-sans tabular-nums font-medium text-teal-700 dark:text-teal-400 sm:text-right inline-flex items-center justify-end gap-1">
                      <Wind className="w-3.5 h-3.5 hidden sm:inline opacity-60" />
                      <span className="sm:hidden text-slate-500 dark:text-slate-400 mr-1">Pod:</span>
                      {formatMl(day.pod_ml)}
                    </span>
                  </div>

                  <div className="col-span-1 flex justify-end text-slate-400 dark:text-slate-500">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
