import { Droplets, Pencil, Plus, RefreshCw, Trash2, Wind } from 'lucide-react';
import { useState } from 'react';
import type { PodLog, TodayState, WaterLog } from '../types';
import { formatDurationIt, formatRomeDayHeading, formatRomeShortDate, formatRomeTime } from '../utils/romeDate';
import { formatLiters, formatMl } from '../utils/validation';

const QUICK_AMOUNTS = [150, 250, 500, 750];

interface TodayViewProps {
  state: TodayState;
  busyAction: string | null;
  onQuickAddWater: (amount: number) => void;
  onQuickAddPod: (amount: number) => void;
  onOpenCustomWater: () => void;
  onOpenCustomPod: () => void;
  onEditWater: (log: WaterLog) => void;
  onDeleteWater: (log: WaterLog) => void;
  onEditPod: (log: PodLog) => void;
  onDeletePod: (log: PodLog) => void;
  onOpenChangePod: () => void;
  onOpenRenamePod: () => void;
  onNavigateHistory: () => void;
}

export function TodayView({
  state,
  busyAction,
  onQuickAddWater,
  onQuickAddPod,
  onOpenCustomWater,
  onOpenCustomPod,
  onEditWater,
  onDeleteWater,
  onEditPod,
  onDeletePod,
  onOpenChangePod,
  onOpenRenamePod,
  onNavigateHistory,
}: TodayViewProps) {
  const [mobileFilter, setMobileFilter] = useState<'acqua' | 'pod'>('acqua');
  const activePod = state.active_pod;

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Page title row */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {formatRomeDayHeading(state.local_date)}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {formatRomeShortDate(state.local_date)} · Europe/Rome
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateHistory}
          className="min-h-[44px] px-3 text-sm font-medium text-sky-700 dark:text-sky-400 hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg"
        >
          Vedi storico
        </button>
      </div>

      {/* Two main independent trackers: Water today & Active Air Up pod */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 items-stretch">
        {/* Card 1: Water today */}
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
                  Acqua bevuta oggi
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {formatLiters(state.water_total_ml)}
              </span>
            </div>

            <div className="mt-4 mb-5 sm:mt-6 sm:mb-7">
              <p
                data-testid="water-today-total"
                className="flex items-baseline gap-1.5 tracking-tight text-slate-900 dark:text-slate-50"
              >
                <span className="text-4xl sm:text-5xl font-bold font-sans tabular-nums">
                  {Math.round(state.water_total_ml).toLocaleString('it-IT')}
                </span>
                <span className="text-xl sm:text-2xl font-medium text-slate-500 dark:text-slate-400">
                  ml
                </span>
              </p>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                {state.water_logs.length === 0
                  ? 'Nessuna aggiunta registrata oggi'
                  : state.water_logs.length === 1
                    ? '1 registrazione oggi'
                    : `${state.water_logs.length} registrazioni oggi`}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {QUICK_AMOUNTS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onQuickAddWater(amount)}
                  aria-label={`Aggiungi ${amount} ml di acqua`}
                  className="min-h-[46px] sm:min-h-[48px] px-2 rounded-xl bg-sky-50 hover:bg-sky-100 active:scale-[0.98] dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-200 tabular-nums text-sm font-semibold transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 whitespace-nowrap"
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
                  aria-label="Rinomina pod attivo"
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="mt-4 mb-5 sm:mt-6 sm:mb-7">
              <p
                data-testid="pod-active-total"
                className="flex items-baseline gap-1.5 tracking-tight text-slate-900 dark:text-slate-50"
              >
                <span className="text-4xl sm:text-5xl font-bold font-sans tabular-nums">
                  {Math.round(activePod?.total_ml ?? 0).toLocaleString('it-IT')}
                </span>
                <span className="text-xl sm:text-2xl font-medium text-slate-500 dark:text-slate-400">
                  ml
                </span>
              </p>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                {activePod
                  ? `Oggi: ${formatMl(state.pod_today_ml)} · ${formatDurationIt(activePod.duration_hours)}`
                  : 'Nessun pod attivo'}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {QUICK_AMOUNTS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onQuickAddPod(amount)}
                  aria-label={`Aggiungi ${amount} ml al pod Air Up`}
                  className="min-h-[46px] sm:min-h-[48px] px-2 rounded-xl bg-teal-50 hover:bg-teal-100 active:scale-[0.98] dark:bg-teal-950/50 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-200 tabular-nums text-sm font-semibold transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 whitespace-nowrap"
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

      {/* Today's entries */}
      <section aria-labelledby="entries-section-title" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="entries-section-title"
            className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          >
            Registrazioni di oggi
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
                  Usa i pulsanti qui sopra per aggiungere la prima acqua di oggi.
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
                  Nessun ml registrato sul pod oggi.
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
