import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertCircle,
  Check,
  Edit3,
  Mic,
  MicOff,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  EXPENSE_CATEGORIES,
  type Category,
  type Currency,
  type ParsedExpenseDraft,
  type TransactionCreatePayload,
  type TransactionType,
} from '../types/api';
import { ApiClientError, type FinanceApiClient } from '../services/apiClient';
import { captureSpanishVoiceText, isVoiceInputSupported } from '../services/voiceInput';
import { formatUsd, formatVes, parseDecimalInput, roundMoney, todayIsoDate } from '../utils/format';

export type QuickEntryMode = 'ai' | 'manual';

interface QuickEntryModalProps {
  open: boolean;
  initialMode: QuickEntryMode;
  apiClient: FinanceApiClient;
  exchangeRate: number;
  isOnline: boolean;
  onClose: () => void;
  onSubmitTransaction: (
    payload: Omit<TransactionCreatePayload, 'client_id'>,
  ) => Promise<boolean>;
}

const QUICK_PHRASES = [
  'Café y pan $3.50',
  'Pasaje Bs 60',
  'Mercado comida $18.25',
  'Farmacia $9.40',
];

export function QuickEntryModal({
  open,
  initialMode,
  apiClient,
  exchangeRate,
  isOnline,
  onClose,
  onSubmitTransaction,
}: QuickEntryModalProps) {
  const sheetRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<QuickEntryMode>(initialMode);
  const [step, setStep] = useState<'input' | 'confirm'>('input');

  // AI input state
  const [aiText, setAiText] = useState('');
  const [aiCurrency, setAiCurrency] = useState<Currency>('USD');
  const [parsingAi, setParsingAi] = useState(false);
  const [listeningVoice, setListeningVoice] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Parsed confirmation drafts (editable before saving)
  const [drafts, setDrafts] = useState<ParsedExpenseDraft[]>([]);

  // Manual 1-tap form state
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [category, setCategory] = useState<Category>('comida');
  const [description, setDescription] = useState('');
  const [occurredOn, setOccurredOn] = useState(todayIsoDate());
  const [saving, setSaving] = useState(false);

  const voiceSupported = isVoiceInputSupported();

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setStep('input');
    setAiText('');
    setAiCurrency('USD');
    setDrafts([]);
    setTxType('expense');
    setAmountInput('');
    setCurrency('USD');
    setCategory('comida');
    setDescription('');
    setOccurredOn(todayIsoDate());
    setFallbackNotice(null);
    setErrorBanner(null);
    setParsingAi(false);
    setSaving(false);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open || !sheetRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        sheetRef.current,
        { y: 28, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.22, ease: 'power2.out' },
      );
    });
    return () => ctx.revert();
  }, [open, mode, step]);

  if (!open) return null;

  const switchToManualWithPreservedText = (textToKeep: string, reason: string) => {
    setDescription(textToKeep.trim());
    setMode('manual');
    setStep('input');
    setFallbackNotice(reason);
    setErrorBanner(null);
  };

  const handleVoiceDictation = async () => {
    setErrorBanner(null);
    setListeningVoice(true);
    try {
      const spoken = await captureSpanishVoiceText();
      setAiText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
    } catch (error) {
      setErrorBanner(
        error instanceof Error ? error.message : 'No se pudo dictar por voz en este momento.',
      );
    } finally {
      setListeningVoice(false);
    }
  };

  const handleInterpretAI = async () => {
    const cleanText = aiText.trim();
    if (cleanText.length < 2) {
      setErrorBanner('Escribe o dicta primero qué compraste o recibiste.');
      return;
    }

    if (!isOnline) {
      switchToManualWithPreservedText(
        cleanText,
        'Estás sin internet, así que pasamos directo al formulario manual conservando tu texto.',
      );
      return;
    }

    setParsingAi(true);
    setErrorBanner(null);
    setFallbackNotice(null);

    try {
      const parsed = await apiClient.parseExpenseWithAI({
        text: cleanText,
        reference_date: todayIsoDate(),
        default_currency: aiCurrency,
        exchange_rate: exchangeRate > 0 ? exchangeRate : undefined,
      });
      setDrafts(parsed);
      setStep('confirm');
    } catch (error) {
      // Automatic fallback to manual preserving the user's typed/dictated text
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo interpretar automáticamente. Completa el monto abajo y guárdalo.';
      const guidance =
        error instanceof ApiClientError && error.isUnauthorized
          ? ' Revisa la API Key en Ajustes y luego vuelve a intentar; también puedes registrar el gasto manualmente ahora.'
          : ' Conservamos tu texto para que no tengas que escribirlo de nuevo.';
      switchToManualWithPreservedText(
        cleanText,
        `${message}${guidance}`,
      );
    } finally {
      setParsingAi(false);
    }
  };

  const updateDraft = (index: number, patch: Partial<ParsedExpenseDraft>) => {
    setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const handleConfirmDrafts = async () => {
    setErrorBanner(null);
    for (const draft of drafts) {
      if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
        setErrorBanner('Todos los montos deben ser mayores a cero.');
        return;
      }
    }

    setSaving(true);
    try {
      for (const draft of drafts) {
        const ok = await onSubmitTransaction({
          type: draft.type,
          amount: roundMoney(draft.amount),
          currency: draft.currency,
          category: draft.category,
          description: draft.description.trim() || null,
          occurred_on: draft.occurred_on || todayIsoDate(),
          exchange_rate:
            draft.currency === 'VES' && exchangeRate > 0 ? exchangeRate : undefined,
        });
        if (!ok) {
          return;
        }
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleManualSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorBanner(null);
    const parsedAmount = parseDecimalInput(amountInput);
    if (parsedAmount === null) {
      setErrorBanner('Escribe un monto válido mayor a 0 (ejemplo: 4.50).');
      return;
    }

    setSaving(true);
    try {
      const ok = await onSubmitTransaction({
        type: txType,
        amount: parsedAmount,
        currency,
        category: txType === 'income' && category === 'comida' ? 'sueldo' : category,
        description: description.trim() || null,
        occurred_on: occurredOn || todayIsoDate(),
        exchange_rate: currency === 'VES' && exchangeRate > 0 ? exchangeRate : undefined,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const numericManual = parseDecimalInput(amountInput);
  const manualEquivalent =
    numericManual && exchangeRate > 0
      ? currency === 'USD'
        ? `≈ ${formatVes(numericManual * exchangeRate)}`
        : `≈ ${formatUsd(numericManual / exchangeRate)}`
      : null;

  const categoriesForManual: Category[] =
    txType === 'income' ? ['sueldo', 'otros', ...EXPENSE_CATEGORIES] : EXPENSE_CATEGORIES;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#14181F]/65 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-entry-title"
    >
      <div
        ref={sheetRef}
        className="card-surface flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D8D1C3] px-5 py-4">
          <div>
            <h2 id="quick-entry-title" className="text-xl font-bold">
              {step === 'confirm' ? 'Revisa y guarda' : 'Anotar rápido'}
            </h2>
            <p className="text-sm text-[#505965]">
              {step === 'confirm'
                ? 'Puedes corregir cualquier dato antes de guardar.'
                : 'En menos de 10 segundos'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#F6F4EF] text-[#14181F]"
          >
            <X size={22} strokeWidth={1.5} />
          </button>
        </div>

        {/* Mode switch */}
        {step === 'input' && (
          <div className="grid grid-cols-2 gap-2 border-b border-[#D8D1C3] bg-[#EDE8DD] p-2">
            <button
              type="button"
              onClick={() => {
                setMode('ai');
                setErrorBanner(null);
              }}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-base font-bold transition-all duration-150 ease-out"
              style={{
                backgroundColor: mode === 'ai' ? 'var(--bg-elevated)' : 'transparent',
                color: mode === 'ai' ? 'var(--accent)' : 'var(--text-muted)',
                border: mode === 'ai' ? '1px solid var(--border-subtle)' : '1px solid transparent',
              }}
            >
              <Sparkles size={18} strokeWidth={1.5} />
              Con texto o voz
            </button>
            <button
              type="button"
              onClick={() => {
                if (aiText.trim() && !description.trim()) {
                  setDescription(aiText.trim());
                }
                setMode('manual');
                setErrorBanner(null);
              }}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-base font-bold transition-all duration-150 ease-out"
              style={{
                backgroundColor: mode === 'manual' ? 'var(--bg-elevated)' : 'transparent',
                color: mode === 'manual' ? 'var(--accent)' : 'var(--text-muted)',
                border: mode === 'manual' ? '1px solid var(--border-subtle)' : '1px solid transparent',
              }}
            >
              <Edit3 size={18} strokeWidth={1.5} />
              Manual rápido
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {fallbackNotice && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-[#E5B88B] bg-[#FBECE1] p-3.5 text-[#7A3409]"
            >
              <AlertCircle size={20} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              <p className="text-sm font-medium leading-snug">{fallbackNotice}</p>
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-[#F2A7A2] bg-[#FEECEB] p-3.5 text-[#8A1C13]"
            >
              <AlertCircle size={20} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              <p className="text-sm font-semibold leading-snug">{errorBanner}</p>
            </div>
          )}

          {step === 'input' && mode === 'ai' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="ai-expense-input" className="block text-base font-bold">
                  ¿Qué compraste o pagaste?
                </label>
                <p className="text-sm text-[#505965]">
                  Escríbelo como hablas o usa el micrófono.
                </p>
                <textarea
                  id="ai-expense-input"
                  rows={3}
                  value={aiText}
                  onChange={(e) => setAiText(e.target.value)}
                  placeholder="Ejemplo: Gasté $4.50 en pan y queso hoy"
                  className="mt-2 w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] p-4 text-lg text-[#14181F] placeholder:text-[#7D8590]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#505965]">
                  Si no dices la moneda, usar:
                </span>
                <div className="flex gap-2">
                  {(['USD', 'VES'] as Currency[]).map((curr) => (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => setAiCurrency(curr)}
                      className="min-h-[42px] rounded-xl border px-4 font-mono-num text-sm font-bold"
                      style={{
                        borderColor: aiCurrency === curr ? 'var(--accent)' : 'var(--border-subtle)',
                        backgroundColor:
                          aiCurrency === curr ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        color: aiCurrency === curr ? 'var(--accent)' : 'var(--text-primary)',
                      }}
                    >
                      {curr === 'USD' ? '$ USD' : 'Bs. VES'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {QUICK_PHRASES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => setAiText(phrase)}
                    className="rounded-lg border border-[#D8D1C3] bg-[#F6F4EF] px-3 py-1.5 text-sm font-medium text-[#14181F] hover:bg-[#EDE8DD]"
                  >
                    {phrase}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={!voiceSupported || listeningVoice || parsingAi}
                  onClick={() => void handleVoiceDictation()}
                  className="btn-secondary-action flex min-h-[58px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-bold disabled:opacity-50"
                >
                  {listeningVoice ? (
                    <>
                      <MicOff size={22} strokeWidth={1.5} className="text-[#B42318]" />
                      Escuchando...
                    </>
                  ) : (
                    <>
                      <Mic size={22} strokeWidth={1.5} className="text-[#0B6E4F]" />
                      {voiceSupported ? 'Dictar por voz' : 'Voz no disponible'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={parsingAi}
                  onClick={() => void handleInterpretAI()}
                  className="btn-primary-action flex min-h-[58px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-lg font-bold disabled:opacity-60"
                >
                  <Sparkles size={22} strokeWidth={1.5} />
                  {parsingAi ? 'Entendiendo...' : 'Continuar'}
                </button>
              </div>
            </div>
          )}

          {step === 'confirm' && (
            <div className="space-y-4">
              {drafts.map((draft, index) => (
                <div
                  key={`${draft.occurred_on}-${index}`}
                  className="rounded-2xl border border-[#D8D1C3] bg-[#F6F4EF] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold uppercase tracking-wide text-[#0B6E4F]">
                      Movimiento {drafts.length > 1 ? `#${index + 1}` : 'detectado'}
                    </span>
                    <div className="flex gap-1.5">
                      {(['expense', 'income'] as TransactionType[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => updateDraft(index, { type: t })}
                          className="rounded-lg border px-3 py-1 text-sm font-bold"
                          style={{
                            borderColor:
                              draft.type === t ? 'var(--accent)' : 'var(--border-subtle)',
                            backgroundColor:
                              draft.type === t ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                            color: draft.type === t ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          {t === 'expense' ? 'Gasto' : 'Ingreso'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-[#505965]">
                      Descripción
                    </label>
                    <input
                      type="text"
                      value={draft.description}
                      onChange={(e) => updateDraft(index, { description: e.target.value })}
                      className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-base font-semibold"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-[#505965]">Monto</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        inputMode="decimal"
                        value={draft.amount}
                        onChange={(e) =>
                          updateDraft(index, { amount: Number(e.target.value) || 0 })
                        }
                        className="font-mono-num mt-1 min-h-[50px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-xl font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-[#505965]">Moneda</label>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        {(['USD', 'VES'] as Currency[]).map((curr) => (
                          <button
                            key={curr}
                            type="button"
                            onClick={() => updateDraft(index, { currency: curr })}
                            className="font-mono-num min-h-[50px] rounded-xl border text-base font-bold"
                            style={{
                              borderColor:
                                draft.currency === curr
                                  ? 'var(--accent)'
                                  : 'var(--border-subtle)',
                              backgroundColor:
                                draft.currency === curr
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-elevated)',
                              color:
                                draft.currency === curr
                                  ? 'var(--accent)'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {curr}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-[#505965]">
                        Categoría
                      </label>
                      <select
                        value={draft.category}
                        onChange={(e) =>
                          updateDraft(index, { category: e.target.value as Category })
                        }
                        className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3 text-base font-semibold"
                      >
                        {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-[#505965]">Fecha</label>
                      <input
                        type="date"
                        value={draft.occurred_on}
                        onChange={(e) => updateDraft(index, { occurred_on: e.target.value })}
                        className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3 text-sm font-semibold"
                      />
                    </div>
                  </div>
                </div>
              ))}

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleConfirmDrafts()}
                  className="btn-primary-action flex min-h-[58px] flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-lg font-bold disabled:opacity-60"
                >
                  <Check size={22} strokeWidth={1.5} />
                  {saving ? 'Guardando...' : 'Confirmar y guardar'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setStep('input')}
                  className="btn-secondary-action min-h-[54px] rounded-xl px-5 py-3 text-base font-semibold"
                >
                  Editar texto
                </button>
              </div>
            </div>
          )}

          {step === 'input' && mode === 'manual' && (
            <form onSubmit={(e) => void handleManualSubmit(e)} className="space-y-4">
              {/* Type Toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTxType('expense');
                    if (category === 'sueldo') setCategory('comida');
                  }}
                  className="min-h-[50px] rounded-xl border text-base font-bold transition-all duration-150 ease-out"
                  style={{
                    borderColor: txType === 'expense' ? 'var(--accent-warm)' : 'var(--border-subtle)',
                    backgroundColor:
                      txType === 'expense' ? 'var(--accent-warm-soft)' : 'var(--bg-surface)',
                    color: txType === 'expense' ? 'var(--accent-warm)' : 'var(--text-muted)',
                  }}
                >
                  Es un Gasto
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxType('income');
                    setCategory('sueldo');
                  }}
                  className="min-h-[50px] rounded-xl border text-base font-bold transition-all duration-150 ease-out"
                  style={{
                    borderColor: txType === 'income' ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor:
                      txType === 'income' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    color: txType === 'income' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  Es un Ingreso
                </button>
              </div>

              {/* Amount + Currency */}
              <div>
                <label htmlFor="manual-amount-input" className="block text-base font-bold">
                  Monto
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="manual-amount-input"
                    type="text"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="0.00"
                    className="font-mono-num min-h-[60px] flex-1 rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-4 text-2xl font-bold text-[#14181F]"
                  />
                  <div className="flex gap-1.5">
                    {(['USD', 'VES'] as Currency[]).map((curr) => (
                      <button
                        key={curr}
                        type="button"
                        onClick={() => setCurrency(curr)}
                        className="font-mono-num min-h-[60px] min-w-[64px] rounded-xl border px-3 text-base font-bold"
                        style={{
                          borderColor:
                            currency === curr ? 'var(--accent)' : 'var(--border-subtle)',
                          backgroundColor:
                            currency === curr ? 'var(--accent)' : 'var(--bg-surface)',
                          color: currency === curr ? '#FAF8F3' : 'var(--text-primary)',
                        }}
                      >
                        {curr === 'USD' ? '$' : 'Bs'}
                      </button>
                    ))}
                  </div>
                </div>
                {manualEquivalent && (
                  <p className="font-mono-num mt-1 text-sm font-medium text-[#505965]">
                    {manualEquivalent}
                  </p>
                )}
              </div>

              {/* 1-Tap Category Chips */}
              <div>
                <span className="block text-base font-bold">Categoría</span>
                <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {categoriesForManual.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className="min-h-[46px] rounded-xl border px-2.5 py-2 text-sm font-bold transition-all duration-150 ease-out"
                        style={{
                          borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          color: active ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Description & Date */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="manual-description" className="block text-sm font-bold">
                    Nota o descripción
                  </label>
                  <input
                    id="manual-description"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ej. Almuerzo, panadería..."
                    className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-base"
                  />
                </div>
                <div>
                  <label htmlFor="manual-date" className="block text-sm font-bold">
                    Fecha
                  </label>
                  <input
                    id="manual-date"
                    type="date"
                    value={occurredOn}
                    onChange={(e) => setOccurredOn(e.target.value)}
                    className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3 text-sm font-semibold"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="btn-primary-action flex min-h-[60px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-lg font-bold disabled:opacity-60"
              >
                <Check size={22} strokeWidth={1.5} />
                {saving
                  ? 'Guardando...'
                  : isOnline
                    ? 'Guardar movimiento'
                    : 'Guardar sin internet (en cola)'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
