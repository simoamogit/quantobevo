import { Pencil, RefreshCw, Wind } from 'lucide-react';
import type { PodSummary } from '../types';
import { formatDurationIt, formatRomeDateTime } from '../utils/romeDate';
import { formatMl } from '../utils/validation';

interface PodsViewProps {
  pods: PodSummary[];
  loading: boolean;
  error: string | null;
  onOpenChangePod: () => void;
  onOpenRenamePod: (pod: PodSummary) => void;
  onRetry: () => void;
}

export function PodsView({
  pods,
  loading,
  error,
  onOpenChangePod,
  onOpenRenamePod,
  onRetry,
}: PodsViewProps) {
  const activePod = pods.find((p) => p.is_active) ?? null;
  const previousPods = pods.filter((p) => !p.is_active);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Pod Air Up
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Monitora il consumo del pod attuale e consulta la durata dei pod precedenti.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenChangePod}
          className="min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Cambia pod</span>
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Caricamento pod…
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
      ) : (
        <>
          {/* Active pod */}
          {activePod && (
            <section
              aria-labelledby="active-pod-heading"
              className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-7 shadow-sm"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-400">
                    <Wind className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                      In uso adesso
                    </p>
                    <h2
                      id="active-pod-heading"
                      className="text-xl font-semibold text-slate-900 dark:text-slate-50 truncate"
                    >
                      {activePod.name}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenRenamePod(activePod)}
                  aria-label={`Rinomina ${activePod.name}`}
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-5 border-t border-slate-100 dark:border-slate-800 pt-5">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Consumo totale
                  </p>
                  <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-slate-900 dark:text-slate-50">
                    {formatMl(activePod.total_ml)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Iniziato il
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {formatRomeDateTime(activePod.started_at)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Durata finora
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {formatDurationIt(activePod.duration_hours)}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Previous pods archive */}
          <section aria-labelledby="previous-pods-heading" className="space-y-3">
            <h2
              id="previous-pods-heading"
              className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
            >
              Pod precedenti ({previousPods.length})
            </h2>

            <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
              {previousPods.length === 0 ? (
                <div className="px-5 py-9 text-center text-sm text-slate-500 dark:text-slate-400">
                  Quando cambierai pod, quello concluso resterà salvato qui con durata e consumo totale.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80" data-testid="previous-pods-list">
                  {previousPods.map((pod) => (
                    <li
                      key={pod.id}
                      className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {pod.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => onOpenRenamePod(pod)}
                            aria-label={`Rinomina ${pod.name}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {formatRomeDateTime(pod.started_at)} → {pod.ended_at ? formatRomeDateTime(pod.ended_at) : '—'}
                        </p>
                      </div>

                      <div className="flex items-baseline sm:flex-col sm:items-end justify-between gap-1 shrink-0">
                        <p className="text-lg font-bold font-sans tabular-nums text-teal-700 dark:text-teal-400">
                          {formatMl(pod.total_ml)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatDurationIt(pod.duration_hours)}
                          {pod.logs_count > 0 ? ` · ${pod.logs_count} reg.` : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
