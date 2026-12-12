import { useState } from 'react';
import { Check, CheckCircle2, PiggyBank, Plus, RefreshCw, X } from 'lucide-react';
import type { Currency, Goal, GoalCreatePayload, QueuedOperation } from '../types/api';
import { formatHumanDate, formatUsd, formatVes, parseDecimalInput, todayIsoDate } from '../utils/format';

interface GoalsScreenProps {
  goals: Goal[];
  loading: boolean;
  exchangeRate: number;
  pendingQueue: QueuedOperation[];
  onRefresh: () => void;
  onCreateGoal: (payload: GoalCreatePayload) => Promise<boolean>;
  onContributeGoal: (
    goal: Goal,
    input: { amount: number; currency: Currency; note?: string },
  ) => Promise<boolean>;
}

export function GoalsScreen({
  goals,
  loading,
  exchangeRate,
  pendingQueue,
  onRefresh,
  onCreateGoal,
  onContributeGoal,
}: GoalsScreenProps) {
  const [showNewGoal, setShowNewGoal] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalDate, setGoalDate] = useState('');
  const [goalNote, setGoalNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingGoal, setSavingGoal] = useState(false);

  const [contributingGoal, setContributingGoal] = useState<Goal | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribCurrency, setContribCurrency] = useState<Currency>('USD');
  const [contribNote, setContribNote] = useState('');
  const [contribError, setContribError] = useState<string | null>(null);
  const [savingContrib, setSavingContrib] = useState(false);

  const pendingContributionsCount = pendingQueue.filter(
    (op) => op.kind === 'goal_contribution',
  ).length;

  const handleCreateGoalSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (goalName.trim().length < 2) {
      setFormError('Escribe un nombre para la meta (por ejemplo: Emergencias).');
      return;
    }
    const target = parseDecimalInput(goalTarget);
    if (target === null) {
      setFormError('Escribe un monto objetivo en dólares mayor a 0.');
      return;
    }

    setSavingGoal(true);
    try {
      const ok = await onCreateGoal({
        name: goalName.trim(),
        target_amount: target,
        target_date: goalDate || null,
        note: goalNote.trim() || null,
      });
      if (ok) {
        setGoalName('');
        setGoalTarget('');
        setGoalDate('');
        setGoalNote('');
        setShowNewGoal(false);
      }
    } finally {
      setSavingGoal(false);
    }
  };

  const handleContributeSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!contributingGoal) return;
    setContribError(null);
    const amount = parseDecimalInput(contribAmount);
    if (amount === null) {
      setContribError('Escribe un monto válido mayor a 0.');
      return;
    }

    setSavingContrib(true);
    try {
      const ok = await onContributeGoal(contributingGoal, {
        amount,
        currency: contribCurrency,
        note: contribNote.trim() || undefined,
      });
      if (ok) {
        setContributingGoal(null);
        setContribAmount('');
        setContribCurrency('USD');
        setContribNote('');
      }
    } finally {
      setSavingContrib(false);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Metas y Alcancías</h1>
          <p className="text-sm text-[#505965]">Ahorra poco a poco sin estrés</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Actualizar metas"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#FFFDF8]"
          >
            <RefreshCw size={19} strokeWidth={1.5} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowNewGoal(true);
            }}
            className="btn-primary-action flex min-h-[46px] items-center gap-2 rounded-xl px-4 py-2 text-base font-bold"
          >
            <Plus size={20} strokeWidth={1.5} />
            Nueva meta
          </button>
        </div>
      </div>

      {pendingContributionsCount > 0 && (
        <div className="rounded-xl border border-[#A5CDE8] bg-[#E5F2FA] px-4 py-3 text-sm font-bold text-[#0B4A73]">
          Tienes {pendingContributionsCount} abono(s) guardados offline listos para sincronizarse.
        </div>
      )}

      {loading && goals.length === 0 ? (
        <div className="space-y-3" aria-label="Cargando metas">
          {[1, 2].map((item) => (
            <div key={item} className="skeleton-block h-44 w-full rounded-2xl" />
          ))}
        </div>
      ) : goals.length === 0 ? (
        <div className="card-surface rounded-2xl p-7 text-center">
          <div
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <PiggyBank size={28} strokeWidth={1.5} />
          </div>
          <h2 className="mt-3 text-xl font-bold">Crea tu primera alcancía</h2>
          <p className="mt-1 text-base text-[#505965]">
            Puedes ahorrar para medicinas, un gusto, o el fondo de tranquilidad.
          </p>
          <button
            type="button"
            onClick={() => setShowNewGoal(true)}
            className="btn-primary-action mt-5 inline-flex min-h-[52px] items-center gap-2 rounded-xl px-6 py-3 text-base font-bold"
          >
            <Plus size={20} strokeWidth={1.5} />
            Crear primera meta
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {goals.map((goal) => {
            const pct = Math.min(Math.max(goal.progress_percent, 0), 100);
            const currentVes =
              goal.current_amount_ves ??
              (exchangeRate > 0 ? goal.current_amount_usd * exchangeRate : null);

            return (
              <article key={goal.id} className="card-surface rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#B5DEC9]"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {goal.completed ? (
                        <CheckCircle2 size={24} strokeWidth={1.5} />
                      ) : (
                        <PiggyBank size={24} strokeWidth={1.5} />
                      )}
                    </span>
                    <div>
                      <h2 className="text-xl font-bold leading-snug">{goal.name}</h2>
                      {goal.target_date && (
                        <p className="font-mono-num text-xs font-semibold text-[#505965]">
                          Meta para el {formatHumanDate(goal.target_date)}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="font-mono-num rounded-xl border border-[#B5DEC9] bg-[#E3F3EC] px-3 py-1 text-base font-bold text-[#0B6E4F]">
                    {pct.toFixed(0)}%
                  </span>
                </div>

                {/* Progress Bar */}
                <div>
                  <div className="h-4 w-full overflow-hidden rounded-full border border-[#D8D1C3] bg-[#EDE8DD]">
                    <div
                      className="h-full rounded-full transition-all duration-300 ease-out"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: 'var(--accent)',
                      }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-mono-num text-lg font-bold text-[#14181F]">
                      {formatUsd(goal.current_amount_usd)}{' '}
                      <span className="text-sm font-medium text-[#505965]">
                        de {formatUsd(goal.target_amount_usd)}
                      </span>
                    </p>
                    <p className="font-mono-num text-sm font-semibold text-[#505965]">
                      {goal.completed
                        ? '¡Meta completada!'
                        : `Faltan ${formatUsd(goal.remaining_amount_usd)}`}
                    </p>
                  </div>
                  {currentVes !== null && currentVes > 0 && (
                    <p className="font-mono-num text-xs text-[#505965]">
                      Llevas aprox. {formatVes(currentVes)}
                    </p>
                  )}
                </div>

                {goal.note && <p className="text-sm text-[#505965]">{goal.note}</p>}

                <button
                  type="button"
                  onClick={() => {
                    setContribError(null);
                    setContribAmount('');
                    setContribNote('');
                    setContributingGoal(goal);
                  }}
                  className="btn-secondary-action flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-bold"
                >
                  <Plus size={20} strokeWidth={1.5} className="text-[#0B6E4F]" />
                  Abonar a esta meta
                </button>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: Create Goal */}
      {showNewGoal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#14181F]/65 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-goal-title"
        >
          <div className="card-surface w-full max-w-md rounded-t-3xl p-5 sm:rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="new-goal-title" className="text-xl font-bold">
                Crear nueva meta
              </h2>
              <button
                type="button"
                onClick={() => setShowNewGoal(false)}
                aria-label="Cerrar"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#F6F4EF]"
              >
                <X size={20} strokeWidth={1.5} />
              </button>
            </div>

            {formError && (
              <p className="rounded-xl border border-[#F2A7A2] bg-[#FEECEB] p-3 text-sm font-semibold text-[#8A1C13]">
                {formError}
              </p>
            )}

            <form onSubmit={(e) => void handleCreateGoalSubmit(e)} className="space-y-3.5">
              <div>
                <label htmlFor="goal-name" className="block text-sm font-bold">
                  Nombre de la meta
                </label>
                <input
                  id="goal-name"
                  type="text"
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Ej. Fondo de emergencias"
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-base"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="goal-target" className="block text-sm font-bold">
                    Objetivo (USD)
                  </label>
                  <input
                    id="goal-target"
                    type="text"
                    inputMode="decimal"
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(e.target.value)}
                    placeholder="100.00"
                    className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-lg font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="goal-date" className="block text-sm font-bold">
                    Fecha (opcional)
                  </label>
                  <input
                    id="goal-date"
                    type="date"
                    min={todayIsoDate()}
                    value={goalDate}
                    onChange={(e) => setGoalDate(e.target.value)}
                    className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3 text-sm font-semibold"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="goal-note" className="block text-sm font-bold">
                  Nota (opcional)
                </label>
                <input
                  id="goal-note"
                  type="text"
                  value={goalNote}
                  onChange={(e) => setGoalNote(e.target.value)}
                  placeholder="Para tranquilidad familiar"
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-base"
                />
              </div>

              <button
                type="submit"
                disabled={savingGoal}
                className="btn-primary-action flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-lg font-bold disabled:opacity-60"
              >
                <Check size={20} strokeWidth={1.5} />
                {savingGoal ? 'Creando...' : 'Guardar meta'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Manual Contribution */}
      {contributingGoal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#14181F]/65 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="contrib-title"
        >
          <div className="card-surface w-full max-w-md rounded-t-3xl p-5 sm:rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="contrib-title" className="text-xl font-bold">
                  Abonar a {contributingGoal.name}
                </h2>
                <p className="font-mono-num text-sm text-[#505965]">
                  Llevas {formatUsd(contributingGoal.current_amount_usd)} de{' '}
                  {formatUsd(contributingGoal.target_amount_usd)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContributingGoal(null)}
                aria-label="Cerrar"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#F6F4EF]"
              >
                <X size={20} strokeWidth={1.5} />
              </button>
            </div>

            {contribError && (
              <p className="rounded-xl border border-[#F2A7A2] bg-[#FEECEB] p-3 text-sm font-semibold text-[#8A1C13]">
                {contribError}
              </p>
            )}

            <form onSubmit={(e) => void handleContributeSubmit(e)} className="space-y-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Monto del abono"
                  value={contribAmount}
                  onChange={(e) => setContribAmount(e.target.value)}
                  placeholder="0.00"
                  className="font-mono-num min-h-[58px] flex-1 rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-4 text-2xl font-bold"
                />
                {(['USD', 'VES'] as Currency[]).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => setContribCurrency(curr)}
                    className="font-mono-num min-h-[58px] min-w-[62px] rounded-xl border px-3 text-base font-bold"
                    style={{
                      borderColor:
                        contribCurrency === curr ? 'var(--accent)' : 'var(--border-subtle)',
                      backgroundColor:
                        contribCurrency === curr ? 'var(--accent)' : 'var(--bg-surface)',
                      color: contribCurrency === curr ? '#FAF8F3' : 'var(--text-primary)',
                    }}
                  >
                    {curr === 'USD' ? '$' : 'Bs'}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="contrib-note" className="block text-sm font-bold">
                  Nota (opcional)
                </label>
                <input
                  id="contrib-note"
                  type="text"
                  value={contribNote}
                  onChange={(e) => setContribNote(e.target.value)}
                  placeholder="Ahorro de hoy"
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-base"
                />
              </div>

              <button
                type="submit"
                disabled={savingContrib}
                className="btn-primary-action flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-lg font-bold disabled:opacity-60"
              >
                <Check size={20} strokeWidth={1.5} />
                {savingContrib ? 'Abonando...' : 'Confirmar abono'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
