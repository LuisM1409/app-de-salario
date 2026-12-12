import { useMemo } from 'react';
import { CloudOff, Filter, RefreshCw } from 'lucide-react';
import { CategoryIcon } from '../components/CategoryIcon';
import {
  ALLOWED_CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  type GoalContributionPayload,
  type QueuedOperation,
  type Transaction,
  type TransactionCreatePayload,
} from '../types/api';
import {
  currentMonthIso,
  formatHumanDate,
  formatMonthLabel,
  formatUsd,
  formatVes,
} from '../utils/format';

interface TransactionsScreenProps {
  transactions: Transaction[];
  loading: boolean;
  exchangeRate: number;
  selectedMonth: string;
  selectedCategory: Category | '';
  pendingQueue: QueuedOperation[];
  onChangeMonth: (month: string) => void;
  onChangeCategory: (category: Category | '') => void;
  onRefresh: () => void;
}

interface UnifiedRow {
  key: string;
  isOfflineQueued: boolean;
  type: 'income' | 'expense' | 'goal_contribution';
  category: Category;
  description: string;
  occurredOn: string;
  amount: number;
  currency: 'USD' | 'VES';
  amountUsd: number;
  amountVes: number | null;
}

export function TransactionsScreen({
  transactions,
  loading,
  exchangeRate,
  selectedMonth,
  selectedCategory,
  pendingQueue,
  onChangeMonth,
  onChangeCategory,
  onRefresh,
}: TransactionsScreenProps) {
  const rows = useMemo<UnifiedRow[]>(() => {
    const queuedRows: UnifiedRow[] = pendingQueue
      .map((op): UnifiedRow | null => {
        if (op.kind === 'transaction') {
          const p = op.payload as TransactionCreatePayload;
          const usd =
            p.currency === 'USD'
              ? p.amount
              : exchangeRate > 0
                ? p.amount / exchangeRate
                : 0;
          const ves =
            p.currency === 'VES'
              ? p.amount
              : exchangeRate > 0
                ? p.amount * exchangeRate
                : null;
          return {
            key: `queued-${op.client_id}`,
            isOfflineQueued: true,
            type: p.type,
            category: p.category,
            description: p.description || CATEGORY_LABELS[p.category],
            occurredOn: p.occurred_on,
            amount: p.amount,
            currency: p.currency,
            amountUsd: usd,
            amountVes: ves,
          };
        }

        const c = op.payload as GoalContributionPayload;
        const usd =
          c.currency === 'USD'
            ? c.amount
            : exchangeRate > 0
              ? c.amount / exchangeRate
              : 0;
        const ves =
          c.currency === 'VES'
            ? c.amount
            : exchangeRate > 0
              ? c.amount * exchangeRate
              : null;
        return {
          key: `queued-${op.client_id}`,
          isOfflineQueued: true,
          type: 'goal_contribution',
          category: 'otros',
          description: c.note || `Aporte a ${op.goal_name || 'meta'}`,
          occurredOn: c.occurred_on || op.created_at.slice(0, 10),
          amount: c.amount,
          currency: c.currency,
          amountUsd: usd,
          amountVes: ves,
        };
      })
      .filter((row): row is UnifiedRow => {
        if (!row) return false;
        if (selectedMonth && !row.occurredOn.startsWith(selectedMonth)) return false;
        if (selectedCategory && row.category !== selectedCategory) return false;
        return true;
      });

    const syncedRows: UnifiedRow[] = transactions.map((tx) => ({
      key: tx.client_id || String(tx.id),
      isOfflineQueued: false,
      type: tx.type,
      category: tx.category,
      description: tx.description || CATEGORY_LABELS[tx.category],
      occurredOn: tx.occurred_on,
      amount: tx.amount,
      currency: tx.currency,
      amountUsd: tx.amount_usd,
      amountVes:
        tx.amount_ves ??
        (tx.exchange_rate > 1
          ? tx.amount_usd * tx.exchange_rate
          : exchangeRate > 0
            ? tx.amount_usd * exchangeRate
            : null),
    }));

    return [...queuedRows, ...syncedRows];
  }, [pendingQueue, transactions, exchangeRate, selectedMonth, selectedCategory]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, row) => {
        if (row.type === 'income') acc.income += row.amountUsd;
        else acc.expenses += row.amountUsd;
        return acc;
      },
      { income: 0, expenses: 0 },
    );
  }, [rows]);

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Movimientos</h1>
          <p className="text-sm text-[#505965]">
            {selectedMonth ? formatMonthLabel(selectedMonth) : 'Todos los meses'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Recargar movimientos"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#FFFDF8]"
        >
          <RefreshCw size={19} strokeWidth={1.5} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Filters */}
      <section className="card-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#505965]">
            <Filter size={16} strokeWidth={1.5} />
            <span>Filtrar por mes</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="month"
              aria-label="Mes (YYYY-MM)"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="font-mono-num min-h-[42px] rounded-xl border border-[#ABA18F] bg-[#F6F4EF] px-3 text-sm font-bold"
            />
            {selectedMonth ? (
              <button
                type="button"
                onClick={() => onChangeMonth('')}
                className="min-h-[42px] rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 text-sm font-bold"
              >
                Todos
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onChangeMonth(currentMonthIso())}
                className="min-h-[42px] rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 text-sm font-bold"
              >
                Este mes
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onChangeCategory('')}
            className="min-h-[40px] shrink-0 rounded-xl border px-3.5 text-sm font-bold transition-all duration-150 ease-out"
            style={{
              borderColor: selectedCategory === '' ? 'var(--accent)' : 'var(--border-subtle)',
              backgroundColor:
                selectedCategory === '' ? 'var(--accent)' : 'var(--bg-surface)',
              color: selectedCategory === '' ? '#FAF8F3' : 'var(--text-primary)',
            }}
          >
            Todas
          </button>
          {ALLOWED_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onChangeCategory(cat)}
                className="min-h-[40px] shrink-0 rounded-xl border px-3.5 text-sm font-bold transition-all duration-150 ease-out"
                style={{
                  borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  backgroundColor: active ? 'var(--accent)' : 'var(--bg-surface)',
                  color: active ? '#FAF8F3' : 'var(--text-primary)',
                }}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>
      </section>

      {/* Totals Strip */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card-surface rounded-2xl p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-[#505965]">Ingresos</p>
          <p className="font-mono-num mt-1 text-xl font-bold text-[#0B6E4F]">
            +{formatUsd(totals.income)}
          </p>
        </div>
        <div className="card-surface rounded-2xl p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-[#505965]">
            Gastos y metas
          </p>
          <p className="font-mono-num mt-1 text-xl font-bold text-[#B85214]">
            -{formatUsd(totals.expenses)}
          </p>
        </div>
      </div>

      {/* Transactions List */}
      <section className="card-surface rounded-2xl divide-y divide-[#E7E1D5]">
        {loading && rows.length === 0 ? (
          <div className="space-y-3 p-4" aria-label="Cargando movimientos">
            {[1, 2, 3, 4].map((item) => (
              <div key={item} className="skeleton-block h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-lg font-bold">No hay movimientos en este filtro</p>
            <p className="mt-1 text-base text-[#505965]">
              Cambia el mes o la categoría, o anota un gasto nuevo desde Inicio.
            </p>
          </div>
        ) : (
          rows.map((row) => {
            const isIncome = row.type === 'income';
            const secondaryEquivalent =
              row.currency === 'USD'
                ? row.amountVes && row.amountVes > 0
                  ? formatVes(row.amountVes)
                  : null
                : formatUsd(row.amountUsd);

            return (
              <div key={row.key} className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <CategoryIcon category={row.category} type={row.type} />
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-[#14181F]">
                      {row.description}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-num text-xs font-medium text-[#505965]">
                        {CATEGORY_LABELS[row.category]} · {formatHumanDate(row.occurredOn)}
                      </span>
                      {row.isOfflineQueued && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#A5CDE8] bg-[#E5F2FA] px-2 py-0.5 text-xs font-bold text-[#0B4A73]">
                          <CloudOff size={12} strokeWidth={1.5} />
                          Pendiente por sincronizar
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p
                    className="font-mono-num text-lg font-bold"
                    style={{ color: isIncome ? 'var(--accent)' : 'var(--text-primary)' }}
                  >
                    {isIncome ? '+' : '-'}
                    {row.currency === 'USD' ? formatUsd(row.amount) : formatVes(row.amount)}
                  </p>
                  {secondaryEquivalent && (
                    <p className="font-mono-num text-xs font-semibold text-[#505965]">
                      ≈ {secondaryEquivalent}
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
