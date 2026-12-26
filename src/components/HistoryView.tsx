import { ChevronRight } from 'lucide-react';
import type { DaySummary } from '../types';
import { formatRomeDayHeading, formatRomeShortDate } from '../utils/romeDate';
import { formatMl } from '../utils/validation';

interface HistoryViewProps {
  days: DaySummary[];
  loading: boolean;
  error: string | null;
  onSelectDay: (dateKey: string) => void;
  onRetry: () => void;
}

export function HistoryView({
  days,
  loading,
  error,
  onSelectDay,
  onRetry,
}: HistoryViewProps) {
  const totalWater = days.reduce((acc, d) => acc + d.water_ml, 0);
  const totalPod = days.reduce((acc, d) => acc + d.pod_ml, 0);
  const waterDaysCount = days.filter((d) => d.water_ml > 0).length;
  const avgWater = waterDaysCount > 0 ? Math.round(totalWater / waterDaysCount) : 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Storico giornaliero
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Acqua e consumo del pod Air Up salvati giorno per giorno (Europe/Rome).
        </p>
      </div>

      {/* Simple, restrained summary metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 border-y border-slate-200 dark:border-slate-800 py-5">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Media acqua giornaliera
          </p>
          <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-slate-900 dark:text-slate-50">
            {formatMl(avgWater)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Acqua registrata
          </p>
          <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-sky-700 dark:text-sky-400">
            {formatMl(totalWater)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Consumo pod registrato
          </p>
          <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-teal-700 dark:text-teal-400">
            {formatMl(totalPod)}
          </p>
        </div>
      </div>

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
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatRomeShortDate(day.local_date)}
                    </p>
                  </div>

                  <div className="col-span-5 sm:col-span-6 flex flex-col sm:grid sm:grid-cols-2 items-end sm:items-center gap-0.5 sm:gap-2">
                    <span className="text-sm sm:text-base font-sans tabular-nums font-semibold text-sky-700 dark:text-sky-400 sm:text-right">
                      {formatMl(day.water_ml)}
                    </span>
                    <span className="text-xs sm:text-base font-sans tabular-nums font-medium text-teal-700 dark:text-teal-400 sm:text-right">
                      <span className="sm:hidden text-slate-500 dark:text-slate-400 font-sans mr-1">Pod:</span>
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
