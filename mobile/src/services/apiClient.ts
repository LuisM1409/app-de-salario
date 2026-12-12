import {
  ALLOWED_CATEGORIES,
  type ApiErrorBody,
  type Category,
  type Currency,
  type DashboardSummary,
  type FinancialConfig,
  type Goal,
  type GoalContributionPayload,
  type GoalContributionResponse,
  type GoalCreatePayload,
  type HealthResponse,
  type ParsedExpenseDraft,
  type ParseExpenseRequest,
  type PayCycle,
  type ServerSettings,
  type Transaction,
  type TransactionCreatePayload,
  type TransactionListResponse,
  type TransactionType,
  type WeeklySummaryResponse,
} from '../types/api';
import { roundMoney, todayIsoDate } from '../utils/format';
import { normalizeBaseUrl } from './storage';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly isNetworkError: boolean;
  readonly isUnauthorized: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      isNetworkError?: boolean;
    } = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'UNKNOWN_ERROR';
    this.isNetworkError = options.isNetworkError ?? false;
    this.isUnauthorized = this.status === 401 || this.code === 'UNAUTHORIZED';
  }
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function normalizeCategory(value: unknown): Category {
  if (typeof value === 'string' && (ALLOWED_CATEGORIES as string[]).includes(value)) {
    return value as Category;
  }
  return 'otros';
}

function normalizeCurrency(value: unknown): Currency {
  return value === 'VES' ? 'VES' : 'USD';
}

function normalizeType(value: unknown): TransactionType {
  if (value === 'income' || value === 'expense' || value === 'goal_contribution') {
    return value;
  }
  return 'expense';
}

function normalizePayCycle(value: unknown): PayCycle {
  if (value === 'weekly' || value === 'biweekly' || value === 'monthly') {
    return value;
  }
  return 'biweekly';
}

function normalizeTransaction(raw: Record<string, unknown>): Transaction {
  const amount = roundMoney(toNumber(raw.amount));
  const exchangeRate = toNumber(raw.exchange_rate, 1);
  const amountUsd = roundMoney(toNumber(raw.amount_usd, amount));
  const amountVes =
    raw.amount_ves !== undefined && raw.amount_ves !== null
      ? roundMoney(toNumber(raw.amount_ves))
      : exchangeRate > 1
        ? roundMoney(amountUsd * exchangeRate)
        : null;

  return {
    id: Math.trunc(toNumber(raw.id)),
    client_id: String(raw.client_id ?? ''),
    type: normalizeType(raw.type),
    amount,
    currency: normalizeCurrency(raw.currency),
    amount_usd: amountUsd,
    amount_ves: amountVes,
    exchange_rate: exchangeRate,
    category: normalizeCategory(raw.category),
    description: typeof raw.description === 'string' ? raw.description : null,
    occurred_on: String(raw.occurred_on ?? todayIsoDate()),
    goal_id: raw.goal_id !== null && raw.goal_id !== undefined ? Math.trunc(toNumber(raw.goal_id)) : null,
    suggested_roundup_usd: roundMoney(toNumber(raw.suggested_roundup_usd, 0)),
    created_at: String(raw.created_at ?? new Date().toISOString()),
  };
}

function normalizeGoal(raw: Record<string, unknown>): Goal {
  const targetUsd = roundMoney(toNumber(raw.target_amount_usd ?? raw.target_amount));
  const currentUsd = roundMoney(toNumber(raw.current_amount_usd ?? raw.current_amount));
  const remainingUsd = roundMoney(
    toNumber(raw.remaining_amount_usd, Math.max(targetUsd - currentUsd, 0)),
  );
  const computedProgress =
    targetUsd > 0 ? Math.min(roundMoney((currentUsd * 100) / targetUsd), 100) : 0;

  return {
    id: Math.trunc(toNumber(raw.id)),
    name: String(raw.name ?? 'Meta'),
    target_amount_usd: targetUsd,
    current_amount_usd: currentUsd,
    remaining_amount_usd: remainingUsd,
    progress_percent: roundMoney(toNumber(raw.progress_percent, computedProgress)),
    completed: Boolean(raw.completed ?? (targetUsd > 0 && currentUsd >= targetUsd)),
    target_amount_ves:
      raw.target_amount_ves !== undefined && raw.target_amount_ves !== null
        ? roundMoney(toNumber(raw.target_amount_ves))
        : null,
    current_amount_ves:
      raw.current_amount_ves !== undefined && raw.current_amount_ves !== null
        ? roundMoney(toNumber(raw.current_amount_ves))
        : null,
    target_date: typeof raw.target_date === 'string' ? raw.target_date : null,
    note: typeof raw.note === 'string' ? raw.note : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

function normalizeDashboard(raw: Record<string, unknown>): DashboardSummary {
  const rate = toNumber(raw.exchange_rate_ves_per_usd ?? raw.exchange_rate, 0);
  const availableUsd = roundMoney(
    toNumber(raw.available_balance_usd ?? raw.balance_usd ?? raw.remaining_balance_usd),
  );
  const availableVes = roundMoney(
    toNumber(
      raw.available_balance_ves ?? raw.balance_ves,
      rate > 0 ? availableUsd * rate : 0,
    ),
  );
  const safeDailyUsd = roundMoney(
    toNumber(raw.safe_daily_budget_usd ?? raw.daily_budget_usd ?? raw.available_today_usd),
  );
  const safeDailyVes = roundMoney(
    toNumber(
      raw.safe_daily_budget_ves ?? raw.daily_budget_ves,
      rate > 0 ? safeDailyUsd * rate : 0,
    ),
  );
  const daysUntilPayday = Math.max(
    0,
    Math.trunc(toNumber(raw.days_until_next_payday ?? raw.days_remaining, 0)),
  );
  const recentRaw = Array.isArray(raw.recent_transactions) ? raw.recent_transactions : [];

  return {
    available_balance_usd: availableUsd,
    available_balance_ves: availableVes,
    safe_daily_budget_usd: safeDailyUsd,
    safe_daily_budget_ves: safeDailyVes,
    days_until_next_payday: daysUntilPayday,
    exchange_rate_ves_per_usd: rate,
    income_usd: roundMoney(toNumber(raw.income_usd)),
    expenses_usd: roundMoney(toNumber(raw.expenses_usd)),
    goal_contributions_usd: roundMoney(toNumber(raw.goal_contributions_usd)),
    goals_saved_total_usd: roundMoney(toNumber(raw.goals_saved_total_usd)),
    fixed_payments_reserve_usd:
      raw.fixed_payments_reserve_usd !== undefined
        ? roundMoney(toNumber(raw.fixed_payments_reserve_usd))
        : undefined,
    next_payday: typeof raw.next_payday === 'string' ? raw.next_payday : null,
    recent_transactions: recentRaw.map((item) =>
      normalizeTransaction((item ?? {}) as Record<string, unknown>),
    ),
    generated_at: typeof raw.generated_at === 'string' ? raw.generated_at : undefined,
  };
}

export class FinanceApiClient {
  private settings: ServerSettings;
  private readonly fetcher: typeof fetch;

  constructor(settings: ServerSettings, fetcher: typeof fetch = fetch.bind(globalThis)) {
    this.settings = settings;
    this.fetcher = fetcher;
  }

  updateSettings(settings: ServerSettings): void {
    this.settings = settings;
  }

  getSettings(): ServerSettings {
    return this.settings;
  }

  private buildHeaders(): HeadersInit {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const key = this.settings.apiKey.trim();
    if (key.length > 0) {
      headers['X-API-Key'] = key;
    }
    return headers;
  }

  private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const base = normalizeBaseUrl(this.settings.baseUrl);
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${base}${normalizedPath}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    options: {
      body?: unknown;
      query?: Record<string, string | number | undefined>;
      timeoutMs?: number;
    } = {},
  ): Promise<T> {
    let url: string;
    try {
      url = this.buildUrl(path, options.query);
    } catch {
      throw new ApiClientError(
        'La dirección del servidor no es válida. Revísala en Ajustes.',
        { status: 0, code: 'INVALID_URL', isNetworkError: false },
      );
    }

    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? 15000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetcher(url, {
        method,
        headers: this.buildHeaders(),
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }

      if (!response.ok) {
        const errBody = parsed as Partial<ApiErrorBody> | null;
        const code = errBody?.error?.code || (response.status === 401 ? 'UNAUTHORIZED' : `HTTP_${response.status}`);
        let message = errBody?.error?.message;

        if (response.status === 401 || code === 'UNAUTHORIZED') {
          message =
            'Clave de acceso incorrecta o faltante. Revisa la API Key en Ajustes.';
        } else if (!message) {
          message =
            response.status >= 500
              ? 'El servidor está teniendo problemas. Tus datos locales siguen seguros.'
              : `No se pudo completar la operación (código ${response.status}).`;
        }

        throw new ApiClientError(message, {
          status: response.status,
          code,
          isNetworkError: response.status >= 502 && response.status <= 504,
        });
      }

      return (parsed ?? {}) as T;
    } catch (error) {
      if (error instanceof ApiClientError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiClientError(
          'El servidor tardó demasiado en responder. Verifica tu conexión.',
          { status: 0, code: 'TIMEOUT', isNetworkError: true },
        );
      }
      throw new ApiClientError(
        'Sin conexión al servidor. Puedes seguir anotando y se sincronizará al volver el internet.',
        { status: 0, code: 'NETWORK_ERROR', isNetworkError: true },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async checkHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('GET', '/health', { timeoutMs: 8000 });
  }

  async getDashboardSummary(): Promise<DashboardSummary> {
    const raw = await this.request<Record<string, unknown>>('GET', '/dashboard/summary');
    return normalizeDashboard(raw);
  }

  async getWeeklySummary(): Promise<WeeklySummaryResponse> {
    return this.request<WeeklySummaryResponse>('GET', '/ai/weekly-summary', {
      timeoutMs: 20000,
    });
  }

  async parseExpenseWithAI(payload: ParseExpenseRequest): Promise<ParsedExpenseDraft[]> {
    const raw = await this.request<Record<string, unknown>>('POST', '/ai/parse-expense', {
      body: {
        text: payload.text,
        reference_date: payload.reference_date,
        default_currency: payload.default_currency ?? 'USD',
        ...(payload.exchange_rate ? { exchange_rate: payload.exchange_rate } : {}),
      },
      timeoutMs: 22000,
    });

    const rawItems = Array.isArray(raw.items) ? raw.items : [raw];
    const drafts = rawItems
      .map((item) => (item ?? {}) as Record<string, unknown>)
      .filter((item) => toNumber(item.amount) > 0)
      .map((item): ParsedExpenseDraft => ({
        type: normalizeType(item.type ?? 'expense'),
        description: String(item.description ?? payload.text).trim() || payload.text,
        amount: roundMoney(toNumber(item.amount)),
        currency: normalizeCurrency(item.currency ?? payload.default_currency),
        category: normalizeCategory(item.category),
        occurred_on: String(item.occurred_on ?? payload.reference_date),
        amount_usd:
          item.amount_usd !== undefined && item.amount_usd !== null
            ? roundMoney(toNumber(item.amount_usd))
            : null,
        exchange_rate_used:
          item.exchange_rate_used !== undefined && item.exchange_rate_used !== null
            ? toNumber(item.exchange_rate_used)
            : null,
        suggested_roundup_usd:
          item.suggested_roundup_usd !== undefined && item.suggested_roundup_usd !== null
            ? roundMoney(toNumber(item.suggested_roundup_usd))
            : null,
      }));

    if (drafts.length === 0) {
      throw new ApiClientError(
        'No se pudo interpretar el gasto automáticamente. Puedes completarlo manualmente.',
        { status: 422, code: 'AI_PARSE_UNAVAILABLE' },
      );
    }
    return drafts;
  }

  async listTransactions(params: {
    month?: string;
    category?: Category | '';
    limit?: number;
    offset?: number;
  } = {}): Promise<TransactionListResponse> {
    const raw = await this.request<Record<string, unknown>>('GET', '/transactions', {
      query: {
        month: params.month,
        category: params.category || undefined,
        limit: params.limit ?? 100,
        offset: params.offset ?? 0,
      },
    });
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items = rawItems.map((item) =>
      normalizeTransaction((item ?? {}) as Record<string, unknown>),
    );
    return {
      items,
      total: Math.trunc(toNumber(raw.total, items.length)),
      offset: Math.trunc(toNumber(raw.offset, 0)),
      limit: Math.trunc(toNumber(raw.limit, 100)),
      totals: raw.totals as TransactionListResponse['totals'],
    };
  }

  async createTransaction(payload: TransactionCreatePayload): Promise<Transaction> {
    const cleanPayload: TransactionCreatePayload = {
      ...payload,
      amount: roundMoney(payload.amount),
      description: payload.description?.trim() || null,
    };
    const raw = await this.request<Record<string, unknown>>('POST', '/transactions', {
      body: cleanPayload,
    });
    return normalizeTransaction(raw);
  }

  async listGoals(): Promise<Goal[]> {
    const raw = await this.request<unknown>('GET', '/goals');
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as Record<string, unknown>)?.items)
        ? ((raw as Record<string, unknown>).items as unknown[])
        : [];
    return list.map((item) => normalizeGoal((item ?? {}) as Record<string, unknown>));
  }

  async createGoal(payload: GoalCreatePayload): Promise<Goal> {
    const raw = await this.request<Record<string, unknown>>('POST', '/goals', {
      body: {
        name: payload.name.trim(),
        target_amount: roundMoney(payload.target_amount),
        target_date: payload.target_date || null,
        note: payload.note?.trim() || null,
      },
    });
    return normalizeGoal(raw);
  }

  async contributeToGoal(
    goalId: number,
    payload: GoalContributionPayload,
  ): Promise<GoalContributionResponse> {
    const raw = await this.request<Record<string, unknown>>(
      'POST',
      `/goals/${goalId}/contribute`,
      {
        body: {
          client_id: payload.client_id,
          amount: roundMoney(payload.amount),
          currency: payload.currency,
          ...(payload.exchange_rate ? { exchange_rate: payload.exchange_rate } : {}),
          note: payload.note?.trim() || null,
          occurred_on: payload.occurred_on ?? todayIsoDate(),
          is_roundup: Boolean(payload.is_roundup),
        },
      },
    );
    const tx = normalizeTransaction(raw);
    return {
      ...tx,
      goal: raw.goal ? normalizeGoal(raw.goal as Record<string, unknown>) : undefined,
    };
  }

  async getConfig(): Promise<FinancialConfig> {
    const raw = await this.request<Record<string, unknown>>('GET', '/config');
    return {
      base_salary: roundMoney(toNumber(raw.base_salary ?? raw.salary_amount, 0)),
      salary_currency: normalizeCurrency(raw.salary_currency),
      pay_cycle: normalizePayCycle(raw.pay_cycle),
      next_payday: String(raw.next_payday ?? todayIsoDate()),
      exchange_rate_ves_per_usd: toNumber(raw.exchange_rate_ves_per_usd ?? raw.exchange_rate, 0),
      fixed_payments_reserve_usd: roundMoney(
        toNumber(raw.fixed_payments_reserve_usd ?? raw.fixed_reserve_usd, 0),
      ),
    };
  }

  async updateConfig(config: FinancialConfig): Promise<FinancialConfig> {
    const raw = await this.request<Record<string, unknown>>('PUT', '/config', {
      body: {
        base_salary: roundMoney(config.base_salary),
        salary_currency: config.salary_currency,
        pay_cycle: config.pay_cycle,
        next_payday: config.next_payday,
        exchange_rate_ves_per_usd: config.exchange_rate_ves_per_usd,
        fixed_payments_reserve_usd: roundMoney(config.fixed_payments_reserve_usd),
      },
    });
    return {
      base_salary: roundMoney(toNumber(raw.base_salary ?? config.base_salary)),
      salary_currency: normalizeCurrency(raw.salary_currency ?? config.salary_currency),
      pay_cycle: normalizePayCycle(raw.pay_cycle ?? config.pay_cycle),
      next_payday: String(raw.next_payday ?? config.next_payday),
      exchange_rate_ves_per_usd: toNumber(
        raw.exchange_rate_ves_per_usd ?? config.exchange_rate_ves_per_usd,
      ),
      fixed_payments_reserve_usd: roundMoney(
        toNumber(raw.fixed_payments_reserve_usd ?? config.fixed_payments_reserve_usd),
      ),
    };
  }
}
