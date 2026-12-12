import { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Server,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  Currency,
  FinancialConfig,
  PayCycle,
  ServerSettings,
} from '../types/api';
import { ApiClientError, type FinanceApiClient } from '../services/apiClient';
import { todayIsoDate } from '../utils/format';

interface SettingsScreenProps {
  serverSettings: ServerSettings;
  financialConfig: FinancialConfig | null;
  apiClient: FinanceApiClient;
  onSaveServerSettings: (next: ServerSettings) => Promise<void>;
  onSaveFinancialConfig: (next: FinancialConfig) => Promise<boolean>;
}

export function SettingsScreen({
  serverSettings,
  financialConfig,
  apiClient,
  onSaveServerSettings,
  onSaveFinancialConfig,
}: SettingsScreenProps) {
  // Server settings state
  const [baseUrl, setBaseUrl] = useState(serverSettings.baseUrl);
  const [apiKey, setApiKey] = useState(serverSettings.apiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingServer, setSavingServer] = useState(false);
  const [testingHealth, setTestingHealth] = useState(false);
  const [healthStatus, setHealthStatus] = useState<{
    kind: 'ok' | 'error';
    message: string;
  } | null>(null);

  // Financial parameters state
  const [baseSalary, setBaseSalary] = useState(
    financialConfig ? String(financialConfig.base_salary) : '',
  );
  const [salaryCurrency, setSalaryCurrency] = useState<Currency>(
    financialConfig?.salary_currency ?? 'USD',
  );
  const [payCycle, setPayCycle] = useState<PayCycle>(
    financialConfig?.pay_cycle ?? 'biweekly',
  );
  const [nextPayday, setNextPayday] = useState(
    financialConfig?.next_payday ?? todayIsoDate(),
  );
  const [exchangeRate, setExchangeRate] = useState(
    financialConfig ? String(financialConfig.exchange_rate_ves_per_usd) : '',
  );
  const [fixedReserve, setFixedReserve] = useState(
    financialConfig ? String(financialConfig.fixed_payments_reserve_usd) : '0',
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{
    kind: 'ok' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setBaseUrl(serverSettings.baseUrl);
    setApiKey(serverSettings.apiKey);
  }, [serverSettings]);

  useEffect(() => {
    if (!financialConfig) return;
    setBaseSalary(String(financialConfig.base_salary));
    setSalaryCurrency(financialConfig.salary_currency);
    setPayCycle(financialConfig.pay_cycle);
    setNextPayday(financialConfig.next_payday || todayIsoDate());
    setExchangeRate(String(financialConfig.exchange_rate_ves_per_usd));
    setFixedReserve(String(financialConfig.fixed_payments_reserve_usd));
  }, [financialConfig]);

  const handleSaveServer = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingServer(true);
    setHealthStatus(null);
    try {
      await onSaveServerSettings({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
      });
      setHealthStatus({
        kind: 'ok',
        message: 'Datos de conexión guardados en el teléfono.',
      });
    } finally {
      setSavingServer(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingHealth(true);
    setHealthStatus(null);
    try {
      await onSaveServerSettings({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
      });
      const res = await apiClient.checkHealth();
      setHealthStatus({
        kind: 'ok',
        message: `Conexión exitosa (${res.status || 'ok'}${res.database ? ` · Base de datos: ${res.database}` : ''}).`,
      });
    } catch (error) {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo conectar con el servidor. Verifica la dirección HTTPS.';
      setHealthStatus({ kind: 'error', message: msg });
    } finally {
      setTestingHealth(false);
    }
  };

  const handleSaveConfig = async (event: React.FormEvent) => {
    event.preventDefault();
    setConfigFeedback(null);

    const salaryNum = Number(baseSalary.replace(',', '.'));
    const rateNum = Number(exchangeRate.replace(',', '.'));
    const reserveNum = Number((fixedReserve || '0').replace(',', '.'));

    if (!Number.isFinite(salaryNum) || salaryNum < 0) {
      setConfigFeedback({ kind: 'error', message: 'Revisa el monto del sueldo base.' });
      return;
    }
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      setConfigFeedback({
        kind: 'error',
        message: 'La tasa de cambio del día debe ser mayor a cero.',
      });
      return;
    }
    if (!Number.isFinite(reserveNum) || reserveNum < 0) {
      setConfigFeedback({
        kind: 'error',
        message: 'La reserva de pagos fijos no puede ser negativa.',
      });
      return;
    }

    setSavingConfig(true);
    try {
      const ok = await onSaveFinancialConfig({
        base_salary: salaryNum,
        salary_currency: salaryCurrency,
        pay_cycle: payCycle,
        next_payday: nextPayday,
        exchange_rate_ves_per_usd: rateNum,
        fixed_payments_reserve_usd: reserveNum,
      });
      if (ok) {
        setConfigFeedback({
          kind: 'ok',
          message: 'Parámetros financieros actualizados correctamente.',
        });
      }
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <div>
        <h1 className="text-2xl font-bold">Ajustes</h1>
        <p className="text-sm text-[#505965]">
          Configura tu sueldo, la tasa del día y la conexión al servidor
        </p>
      </div>

      {/* Financial Parameters Form */}
      <section className="card-surface rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <SlidersHorizontal size={20} strokeWidth={1.5} />
          </span>
          <div>
            <h2 className="text-lg font-bold">Parámetros financieros</h2>
            <p className="text-sm text-[#505965]">Para calcular tu presupuesto diario seguro</p>
          </div>
        </div>

        {configFeedback && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border p-3.5 text-sm font-semibold"
            style={{
              borderColor: configFeedback.kind === 'ok' ? '#B5DEC9' : '#F2A7A2',
              backgroundColor: configFeedback.kind === 'ok' ? '#E3F3EC' : '#FEECEB',
              color: configFeedback.kind === 'ok' ? '#0B6E4F' : '#8A1C13',
            }}
          >
            {configFeedback.kind === 'ok' ? (
              <CheckCircle2 size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            ) : (
              <ShieldAlert size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            )}
            <span>{configFeedback.message}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cfg-salary" className="block text-sm font-bold">
                Sueldo base
              </label>
              <input
                id="cfg-salary"
                type="text"
                inputMode="decimal"
                value={baseSalary}
                onChange={(e) => setBaseSalary(e.target.value)}
                placeholder="300.00"
                className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-lg font-bold"
              />
            </div>

            <div>
              <span className="block text-sm font-bold">Moneda del sueldo</span>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {(['USD', 'VES'] as Currency[]).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => setSalaryCurrency(curr)}
                    className="font-mono-num min-h-[48px] rounded-xl border text-base font-bold"
                    style={{
                      borderColor:
                        salaryCurrency === curr ? 'var(--accent)' : 'var(--border-subtle)',
                      backgroundColor:
                        salaryCurrency === curr ? 'var(--accent)' : 'var(--bg-surface)',
                      color: salaryCurrency === curr ? '#FAF8F3' : 'var(--text-primary)',
                    }}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cfg-cycle" className="block text-sm font-bold">
                Ciclo de pago
              </label>
              <select
                id="cfg-cycle"
                value={payCycle}
                onChange={(e) => setPayCycle(e.target.value as PayCycle)}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-base font-semibold"
              >
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quincenal</option>
                <option value="monthly">Mensual</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-next-payday" className="block text-sm font-bold">
                Próxima fecha de cobro
              </label>
              <input
                id="cfg-next-payday"
                type="date"
                value={nextPayday}
                onChange={(e) => setNextPayday(e.target.value)}
                className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-sm font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cfg-rate" className="block text-sm font-bold">
                Tasa del día (Bs. por $1)
              </label>
              <input
                id="cfg-rate"
                type="text"
                inputMode="decimal"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                placeholder="52.40"
                className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-lg font-bold"
              />
            </div>

            <div>
              <label htmlFor="cfg-reserve" className="block text-sm font-bold">
                Reserva pagos fijos (USD)
              </label>
              <input
                id="cfg-reserve"
                type="text"
                inputMode="decimal"
                value={fixedReserve}
                onChange={(e) => setFixedReserve(e.target.value)}
                placeholder="45.00"
                className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-lg font-bold"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingConfig}
            className="btn-primary-action flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-bold disabled:opacity-60"
          >
            <Check size={20} strokeWidth={1.5} />
            {savingConfig ? 'Guardando...' : 'Guardar parámetros financieros'}
          </button>
        </form>
      </section>

      {/* Server Connection Settings */}
      <section className="card-surface rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8D1C3] bg-[#F6F4EF] text-[#14181F]">
            <Server size={20} strokeWidth={1.5} />
          </span>
          <div>
            <h2 className="text-lg font-bold">Conexión al servidor</h2>
            <p className="text-sm text-[#505965]">Dirección HTTPS y clave de seguridad</p>
          </div>
        </div>

        {healthStatus && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border p-3.5 text-sm font-semibold"
            style={{
              borderColor: healthStatus.kind === 'ok' ? '#B5DEC9' : '#F2A7A2',
              backgroundColor: healthStatus.kind === 'ok' ? '#E3F3EC' : '#FEECEB',
              color: healthStatus.kind === 'ok' ? '#0B6E4F' : '#8A1C13',
            }}
          >
            {healthStatus.kind === 'ok' ? (
              <CheckCircle2 size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            ) : (
              <ShieldAlert size={18} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            )}
            <span>{healthStatus.message}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSaveServer(e)} className="space-y-4">
          <div>
            <label htmlFor="srv-url" className="block text-sm font-bold">
              URL del servidor (HTTPS)
            </label>
            <input
              id="srv-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://tu-servidor.onrender.com"
              className="font-mono-num mt-1 min-h-[48px] w-full rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-sm font-semibold"
            />
          </div>

          <div>
            <label htmlFor="srv-key" className="block text-sm font-bold">
              API Key (X-API-Key)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="srv-key"
                type={showApiKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Clave secreta de acceso"
                className="font-mono-num min-h-[48px] flex-1 rounded-xl border border-[#ABA18F] bg-[#FFFDF8] px-3.5 text-sm font-semibold"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                aria-label={showApiKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-[#ABA18F] bg-[#F6F4EF]"
              >
                {showApiKey ? (
                  <EyeOff size={20} strokeWidth={1.5} />
                ) : (
                  <Eye size={20} strokeWidth={1.5} />
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="submit"
              disabled={savingServer}
              className="btn-primary-action flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-bold disabled:opacity-60"
            >
              <Check size={19} strokeWidth={1.5} />
              {savingServer ? 'Guardando...' : 'Guardar conexión'}
            </button>

            <button
              type="button"
              disabled={testingHealth}
              onClick={() => void handleTestConnection()}
              className="btn-secondary-action flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-bold disabled:opacity-60"
            >
              <Activity size={19} strokeWidth={1.5} className="text-[#0B6E4F]" />
              {testingHealth ? 'Probando...' : 'Probar conexión'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
