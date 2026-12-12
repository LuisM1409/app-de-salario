import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import {
  ArrowRight,
  CalendarClock,
  CloudOff,
  Edit3,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Wifi,
} from 'lucide-react';
import { CategoryIcon } from '../components/CategoryIcon';
import {
  CATEGORY_LABELS,
  type DashboardSummary,
  type QueuedOperation,
  type TransactionCreatePayload,
  type WeeklySummaryResponse,
} from '../types/api';
import { formatHumanDate, formatRate, formatUsd, formatVes } from '../utils/format';

interface HomeScreenProps {
  dashboard: DashboardSummary | null;
  weeklySummary: WeeklySummaryResponse | null;
  loading: boolean;
  weeklyLoading: boolean;
  isOnline: boolean;
  pendingQueue: QueuedOperation[];
  syncingQueue: boolean;
  onSyncNow: () => void;
  onRefresh: () => void;
  onOpenQuickAI: () => void;
  onOpenQuickManual: () => void;
  onOpenTransactions: () => void;
}

export function HomeScreen({
  dashboard,
  weeklySummary,
  loading,
  weeklyLoading,
  isOnline,
  pendingQueue,
  syncingQueue,
  onSyncNow,
  onRefresh,
  onOpenQuickAI,
  onOpenQuickManual,
  onOpenTransactions,
}: HomeScreenProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.home-stagger',
        { y: 12, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.24,
          stagger: 0.04,
          ease: 'power2.out',
          clearProps: 'transform',
        },
      );
    }, containerRef);
    return () => ctx.revert();
  }, []);

  const queuedTransactions = pendingQueue.filter((op) => op.kind === 'transaction');
  const rate = dashboard?.exchange_rate_ves_per_usd ?? 0;

  return (
    <div ref={containerRef} className="space-y-4 pb-6">
      {/* Status Chips: Exchange Rate + Connection / Pending Sync */}
      <div className="home-stagger flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm font-bold">
          <TrendingUp size={17} strokeWidth={1.5} className="text-[#0B6E4F]" />
          <span>Tasa hoy:</span>
          <span className="font-mono-num text-[#0B6E4F]">
            {rate > 0 ? `Bs. ${formatRate(rate)}` : 'Sin tasa'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-bold"
            style={{
              borderColor: isOnline ? '#B5DEC9' : '#E5B88B',
              backgroundColor: isOnline ? '#E3F3EC' : '#FBECE1',
              color: isOnline ? '#0B6E4F' : '#9A430D',
            }}
          >
            {isOnline ? (
              <>
                <Wifi size={16} strokeWidth={1.5} />
                En línea
              </>
            ) : (
              <>
                <CloudOff size={16} strokeWidth={1.5} />
                Sin internet
              </>
            )}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Actualizar resumen"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] text-[#14181F] hover:bg-[#EDE8DD]"
          >
            <RefreshCw size={18} strokeWidth={1.5} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Pending Offline Sync Banner */}
      {pendingQueue.length > 0 && (
        <div
          role="status"
          className="home-stagger flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#A5CDE8] bg-[#E5F2FA] px-4 py-3 text-[#0B4A73]"
        >
          <div>
            <p className="text-base font-bold">
              {pendingQueue.length}{' '}
              {pendingQueue.length === 1 ? 'registro pendiente' : 'registros pendientes'} por
              sincronizar
            </p>
            <p className="text-sm">
              {isOnline
                ? 'Ya hay internet. Toca sincronizar para subirlos.'
                : 'Se enviarán automáticamente cuando vuelva la conexión.'}
            </p>
          </div>
          {isOnline && (
            <button
              type="button"
              disabled={syncingQueue}
              onClick={onSyncNow}
              className="min-h-[44px] rounded-xl border border-[#0B4A73] bg-[#0E6BA8] px-4 py-2 text-sm font-bold text-[#FAF8F3] disabled:opacity-60"
            >
              {syncingQueue ? 'Sincronizando...' : 'Sincronizar ahora'}
            </button>
          )}
        </div>
      )}

      {/* Main Hero Bento Card */}
      <section className="home-stagger card-hero rounded-2xl p-5 sm:p-6">
        {loading && !dashboard ? (
          <div className="space-y-4" aria-label="Cargando presupuesto diario">
            <div className="h-5 w-44 rounded-lg bg-white/15 animate-pulse" />
            <div className="h-12 w-56 rounded-lg bg-white/20 animate-pulse" />
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="h-20 rounded-xl bg-white/10 animate-pulse" />
              <div className="h-20 rounded-xl bg-white/10 animate-pulse" />
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-[#A7DEC8]">
                  Presupuesto diario seguro hoy
                </p>
                <p className="font-mono-num mt-1 text-4xl font-bold tracking-tight text-[#FAF8F3] sm:text-5xl">
                  {formatUsd(dashboard?.safe_daily_budget_usd ?? 0)}
                </p>
                <p className="font-mono-num mt-1 text-lg font-semibold text-[#D6EAE1]">
                  {formatVes(dashboard?.safe_daily_budget_ves ?? 0)}
                </p>
              </div>

              <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-right">
                <div className="flex items-center justify-end gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#A7DEC8]">
                  <CalendarClock size={15} strokeWidth={1.5} />
                  <span>Próximo cobro</span>
                </div>
                <p className="font-mono-num mt-0.5 text-xl font-bold text-[#FAF8F3]">
                  {dashboard?.days_until_next_payday ?? 0}{' '}
                  {(dashboard?.days_until_next_payday ?? 0) === 1 ? 'día' : 'días'}
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 border-t border-white/15 pt-4 sm:grid-cols-2">
              <div className="rounded-xl bg-white/8 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#B7CEC4]">
                  Saldo disponible total
                </p>
                <p className="font-mono-num mt-1 text-2xl font-bold text-[#FAF8F3]">
                  {formatUsd(dashboard?.available_balance_usd ?? 0)}
                </p>
                <p className="font-mono-num text-sm text-[#D6EAE1]">
                  {formatVes(dashboard?.available_balance_ves ?? 0)}
                </p>
              </div>

              <div className="rounded-xl bg-white/8 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#B7CEC4]">
                  Ahorrado en alcancías
                </p>
                <p className="font-mono-num mt-1 text-2xl font-bold text-[#A7DEC8]">
                  {formatUsd(dashboard?.goals_saved_total_usd ?? 0)}
                </p>
                <p className="font-mono-num text-sm text-[#D6EAE1]">
                  Gastos del mes: {formatUsd(dashboard?.expenses_usd ?? 0)}
                </p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Big <10s Quick Action Buttons */}
      <section className="home-stagger grid grid-cols-1 gap-3 sm:grid-cols-5">
        <button
          type="button"
          onClick={onOpenQuickAI}
          className="btn-primary-action sm:col-span-3 flex min-h-[70px] items-center justify-between rounded-2xl px-5 py-4 text-left transition-all duration-150 ease-out"
        >
          <span className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
              <Plus size={28} strokeWidth={1.5} />
            </span>
            <span>
              <span className="block text-xl font-bold leading-tight">Anotar rápido</span>
              <span className="block text-sm font-medium text-[#D6EAE1]">
                Escribe o dicta en segundos
              </span>
            </span>
          </span>
          <Sparkles size={22} strokeWidth={1.5} className="shrink-0 text-[#A7DEC8]" />
        </button>

        <button
          type="button"
          onClick={onOpenQuickManual}
          className="btn-secondary-action sm:col-span-2 flex min-h-[70px] items-center justify-center gap-2.5 rounded-2xl px-4 py-4 text-base font-bold transition-all duration-150 ease-out"
        >
          <Edit3 size={20} strokeWidth={1.5} className="text-[#0B6E4F]" />
          <span>Registro manual 1 toque</span>
        </button>
      </section>

      {/* Weekly Motivational Summary */}
      <section className="home-stagger card-surface rounded-2xl p-5">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Sparkles size={19} strokeWidth={1.5} />
          </span>
          <h2 className="text-lg font-bold">Tu resumen de la semana</h2>
        </div>

        {weeklyLoading && !weeklySummary ? (
          <div className="mt-3 space-y-2" aria-label="Cargando mensaje semanal">
            <div className="skeleton-block h-4 w-full rounded-md" />
            <div className="skeleton-block h-4 w-5/6 rounded-md" />
          </div>
        ) : (
          <p className="mt-3 text-base leading-relaxed text-[#252B33]">
            {weeklySummary?.summary ||
              'Cada registro cuenta. Anota tus gastos del día para cuidar tu presupuesto hasta el próximo cobro.'}
          </p>
        )}
      </section>

      {/* Recent Movements Preview */}
      <section className="home-stagger card-surface rounded-2xl p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Últimos movimientos</h2>
          <button
            type="button"
            onClick={onOpenTransactions}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-bold text-[#0B6E4F] hover:bg-[#E3F3EC]"
          >
            Ver todos
            <ArrowRight size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="mt-3 divide-y divide-[#E7E1D5]">
          {queuedTransactions.slice(0, 2).map((op) => {
            const payload = op.payload as TransactionCreatePayload;
            return (
              <div key={op.client_id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CategoryIcon category={payload.category} type={payload.type} />
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold">
                      {payload.description || CATEGORY_LABELS[payload.category]}
                    </p>
                    <span className="inline-block rounded-md bg-[#E5F2FA] px-2 py-0.5 text-xs font-bold text-[#0B4A73]">
                      En cola offline
                    </span>
                  </div>
                </div>
                <p className="font-mono-num shrink-0 text-base font-bold text-[#B85214]">
                  {payload.currency === 'USD'
                    ? formatUsd(payload.amount)
                    : formatVes(payload.amount)}
                </p>
              </div>
            );
          })}

          {(dashboard?.recent_transactions ?? []).slice(0, 4).map((tx) => {
            const isIncome = tx.type === 'income';
            return (
              <div key={tx.client_id || tx.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CategoryIcon category={tx.category} type={tx.type} />
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold">
                      {tx.description || CATEGORY_LABELS[tx.category]}
                    </p>
                    <p className="font-mono-num text-xs text-[#505965]">
                      {CATEGORY_LABELS[tx.category]} · {formatHumanDate(tx.occurred_on)}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className="font-mono-num text-base font-bold"
                    style={{ color: isIncome ? 'var(--accent)' : 'var(--text-primary)' }}
                  >
                    {isIncome ? '+' : '-'}
                    {tx.currency === 'USD' ? formatUsd(tx.amount) : formatVes(tx.amount)}
                  </p>
                  <p className="font-mono-num text-xs text-[#505965]">
                    {tx.currency === 'USD'
                      ? formatVes(tx.amount_ves ?? (rate > 0 ? tx.amount_usd * rate : 0))
                      : formatUsd(tx.amount_usd)}
                  </p>
                </div>
              </div>
            );
          })}

          {!loading &&
            queuedTransactions.length === 0 &&
            (dashboard?.recent_transactions.length ?? 0) === 0 && (
              <div className="py-6 text-center">
                <p className="text-base font-semibold text-[#505965]">
                  Todavía no hay movimientos registrados.
                </p>
                <p className="mt-1 text-sm text-[#505965]">
                  Toca <strong>Anotar rápido</strong> arriba para empezar.
                </p>
              </div>
            )}
        </div>
      </section>
    </div>
  );
}
