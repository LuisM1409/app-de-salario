import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { CheckCircle2, PiggyBank, Sparkles, X } from 'lucide-react';
import type { Goal, PendingRoundupPrompt } from '../types/api';
import { formatUsd } from '../utils/format';

interface RoundupModalProps {
  prompt: PendingRoundupPrompt | null;
  goals: Goal[];
  submitting: boolean;
  onConfirm: (goal: Goal) => Promise<void>;
  onDismiss: () => void;
  onGoToGoals: () => void;
}

export function RoundupModal({
  prompt,
  goals,
  submitting,
  onConfirm,
  onDismiss,
  onGoToGoals,
}: RoundupModalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [selectedGoalId, setSelectedGoalId] = useState<number | null>(null);

  useEffect(() => {
    if (prompt && goals.length > 0) {
      const activeGoal = goals.find((g) => !g.completed) ?? goals[0];
      setSelectedGoalId(activeGoal.id);
    } else {
      setSelectedGoalId(null);
    }
  }, [prompt, goals]);

  useEffect(() => {
    if (!prompt || !cardRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cardRef.current,
        { y: 24, opacity: 0, scale: 0.98 },
        { y: 0, opacity: 1, scale: 1, duration: 0.24, ease: 'power2.out' },
      );
    });
    return () => ctx.revert();
  }, [prompt]);

  if (!prompt) return null;

  const selectedGoal = goals.find((g) => g.id === selectedGoalId) ?? goals[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#14181F]/60 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="roundup-title"
    >
      <div
        ref={cardRef}
        className="card-surface w-full max-w-md rounded-2xl p-6"
        style={{ borderColor: '#0B6E4F', borderWidth: '2px' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Sparkles size={24} strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-[#0B6E4F]">
                Ahorro automático
              </p>
              <h2 id="roundup-title" className="text-xl font-bold leading-snug">
                ¿Quieres ahorrar los{' '}
                <span className="font-mono-num text-[#0B6E4F]">
                  {formatUsd(prompt.suggested_roundup_usd)}
                </span>{' '}
                de redondeo en tu meta?
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar sugerencia de redondeo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#F6F4EF] text-[#14181F]"
          >
            <X size={20} strokeWidth={1.5} />
          </button>
        </div>

        <p className="mt-3 text-base text-[#505965]">
          Por tu gasto en <strong>{prompt.expense_description}</strong>, este pequeño vuelto suma
          sin que lo sientas.
        </p>

        {goals.length === 0 ? (
          <div className="mt-5 rounded-xl border border-[#D8D1C3] bg-[#F6F4EF] p-4">
            <p className="text-base font-medium text-[#14181F]">
              Aún no tienes una alcancía creada.
            </p>
            <div className="mt-3 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  onDismiss();
                  onGoToGoals();
                }}
                className="btn-primary-action flex-1 rounded-xl px-4 py-3 text-base font-bold"
              >
                Crear mi primera meta
              </button>
              <button
                type="button"
                onClick={onDismiss}
                className="btn-secondary-action rounded-xl px-4 py-3 text-base font-semibold"
              >
                Ahora no
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 space-y-2">
              <p className="text-sm font-semibold text-[#505965]">Elige a qué meta enviarlo:</p>
              <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto">
                {goals.map((goal) => {
                  const active = selectedGoal?.id === goal.id;
                  return (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => setSelectedGoalId(goal.id)}
                      className="flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-all duration-150 ease-out"
                      style={{
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      }}
                    >
                      <span className="flex items-center gap-3">
                        <PiggyBank
                          size={20}
                          strokeWidth={1.5}
                          style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                        />
                        <span className="text-base font-bold text-[#14181F]">{goal.name}</span>
                      </span>
                      <span className="font-mono-num text-sm font-semibold text-[#0B6E4F]">
                        {goal.progress_percent.toFixed(0)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={submitting || !selectedGoal}
                onClick={() => {
                  if (selectedGoal) {
                    void onConfirm(selectedGoal);
                  }
                }}
                className="btn-primary-action flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-lg font-bold disabled:opacity-60"
              >
                <CheckCircle2 size={22} strokeWidth={1.5} />
                {submitting
                  ? 'Guardando...'
                  : `Sí, ahorrar ${formatUsd(prompt.suggested_roundup_usd)}`}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={onDismiss}
                className="btn-secondary-action min-h-[52px] rounded-xl px-5 py-3 text-base font-semibold"
              >
                No por ahora
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
