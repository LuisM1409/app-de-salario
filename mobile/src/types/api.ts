export type Currency = 'USD' | 'VES';

export type TransactionType = 'income' | 'expense' | 'goal_contribution';

export type Category =
  | 'comida'
  | 'transporte'
  | 'servicios'
  | 'salud'
  | 'hogar'
  | 'personal'
  | 'sueldo'
  | 'otros';

export type PayCycle = 'weekly' | 'biweekly' | 'monthly';

export const ALLOWED_CATEGORIES: Category[] = [
  'comida',
  'transporte',
  'servicios',
  'salud',
  'hogar',
  'personal',
  'sueldo',
  'otros',
];

export const EXPENSE_CATEGORIES: Category[] = [
  'comida',
  'transporte',
  'servicios',
  'salud',
  'hogar',
  'personal',
  'otros',
];

export const CATEGORY_LABELS: Record<Category, string> = {
  comida: 'Comida',
  transporte: 'Transporte',
  servicios: 'Servicios',
  salud: 'Salud',
  hogar: 'Hogar',
  personal: 'Personal',
  sueldo: 'Sueldo',
  otros: 'Otros',
};

export interface ApiErrorDetail {
  code: string;
  message: string;
}

export interface ApiErrorBody {
  error: ApiErrorDetail;
}

export interface ServerSettings {
  baseUrl: string;
  apiKey: string;
}

export interface TransactionCreatePayload {
  client_id: string;
  type: TransactionType;
  amount: number;
  currency: Currency;
  category: Category;
  description?: string | null;
  occurred_on: string;
  exchange_rate?: number | null;
  goal_id?: number | null;
}

export interface Transaction {
  id: number;
  client_id: string;
  type: TransactionType;
  amount: number;
  currency: Currency;
  amount_usd: number;
  amount_ves?: number | null;
  exchange_rate: number;
  category: Category;
  description: string | null;
  occurred_on: string;
  goal_id: number | null;
  suggested_roundup_usd: number;
  created_at: string;
}

export interface TransactionTotals {
  income_usd: number;
  expenses_usd: number;
  goal_contributions_usd: number;
  net_usd: number;
}

export interface TransactionListResponse {
  items: Transaction[];
  total: number;
  offset: number;
  limit: number;
  totals?: TransactionTotals;
}

export interface DashboardSummary {
  available_balance_usd: number;
  available_balance_ves: number;
  safe_daily_budget_usd: number;
  safe_daily_budget_ves: number;
  days_until_next_payday: number;
  exchange_rate_ves_per_usd: number;
  income_usd: number;
  expenses_usd: number;
  goal_contributions_usd: number;
  goals_saved_total_usd: number;
  fixed_payments_reserve_usd?: number;
  next_payday?: string | null;
  recent_transactions: Transaction[];
  generated_at?: string;
}

export interface WeeklySummaryMetrics {
  start_date: string;
  end_date: string;
  income_usd: number;
  expenses_usd: number;
  goal_contributions_usd: number;
  net_usd: number;
  transaction_count: number;
  top_category: Category | null;
  top_category_usd: number;
}

export interface WeeklySummaryResponse {
  summary: string;
  generated_at: string;
  metrics?: WeeklySummaryMetrics;
}

export interface ParseExpenseRequest {
  text: string;
  reference_date: string;
  default_currency?: Currency;
  exchange_rate?: number;
}

export interface ParsedExpenseDraft {
  type: TransactionType;
  description: string;
  amount: number;
  currency: Currency;
  category: Category;
  occurred_on: string;
  amount_usd?: number | null;
  exchange_rate_used?: number | null;
  suggested_roundup_usd?: number | null;
}

export interface Goal {
  id: number;
  name: string;
  target_amount_usd: number;
  current_amount_usd: number;
  remaining_amount_usd: number;
  progress_percent: number;
  completed: boolean;
  target_amount_ves?: number | null;
  current_amount_ves?: number | null;
  target_date?: string | null;
  note?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface GoalCreatePayload {
  name: string;
  target_amount: number;
  target_date?: string | null;
  note?: string | null;
}

export interface GoalContributionPayload {
  client_id: string;
  amount: number;
  currency: Currency;
  exchange_rate?: number | null;
  note?: string | null;
  occurred_on?: string;
  is_roundup?: boolean;
}

export interface GoalContributionResponse extends Transaction {
  goal?: Goal;
}

export interface FinancialConfig {
  base_salary: number;
  salary_currency: Currency;
  pay_cycle: PayCycle;
  next_payday: string;
  exchange_rate_ves_per_usd: number;
  fixed_payments_reserve_usd: number;
}

export interface HealthResponse {
  status: string;
  app?: string;
  environment?: string;
  database?: string;
}

export interface QueuedOperation {
  id: string;
  kind: 'transaction' | 'goal_contribution';
  client_id: string;
  goal_id?: number;
  goal_name?: string;
  payload: TransactionCreatePayload | GoalContributionPayload;
  created_at: string;
  attempts: number;
  last_error?: string;
}

export interface PendingRoundupPrompt {
  suggested_roundup_usd: number;
  expense_description: string;
  exchange_rate?: number;
}
