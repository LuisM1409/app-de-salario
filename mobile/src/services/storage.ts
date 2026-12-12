import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type {
  DashboardSummary,
  FinancialConfig,
  Goal,
  QueuedOperation,
  ServerSettings,
  Transaction,
  WeeklySummaryResponse,
} from '../types/api';

export const DEFAULT_SERVER_URL = 'https://tu-servidor.onrender.com';

const KEYS = {
  SERVER_SETTINGS: 'fm_server_settings_v1',
  OFFLINE_QUEUE: 'fm_offline_queue_v1',
  CACHE_DASHBOARD: 'fm_cache_dashboard_v1',
  CACHE_WEEKLY: 'fm_cache_weekly_v1',
  CACHE_TRANSACTIONS: 'fm_cache_transactions_v1',
  CACHE_GOALS: 'fm_cache_goals_v1',
  CACHE_CONFIG: 'fm_cache_config_v1',
} as const;

async function readRaw(key: string): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { value } = await Preferences.get({ key });
      if (value !== null) return value;
    } catch {
      // Fallback to localStorage below
    }
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeRaw(key: string, value: string): Promise<void> {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore localStorage quota issues
  }
  if (Capacitor.isNativePlatform()) {
    try {
      await Preferences.set({ key, value });
    } catch {
      // Ignore native preferences errors
    }
  }
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const raw = await readRaw(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson<T>(key: string, data: T): Promise<void> {
  await writeRaw(key, JSON.stringify(data));
}

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return DEFAULT_SERVER_URL;

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:') {
      parsed.protocol = 'https:';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export async function loadServerSettings(): Promise<ServerSettings> {
  const saved = await readJson<Partial<ServerSettings>>(KEYS.SERVER_SETTINGS, {});
  return {
    baseUrl: normalizeBaseUrl(saved.baseUrl || DEFAULT_SERVER_URL),
    apiKey: (saved.apiKey ?? '').trim(),
  };
}

export async function saveServerSettings(settings: ServerSettings): Promise<ServerSettings> {
  const clean: ServerSettings = {
    baseUrl: normalizeBaseUrl(settings.baseUrl),
    apiKey: settings.apiKey.trim(),
  };
  await writeJson(KEYS.SERVER_SETTINGS, clean);
  return clean;
}

export async function loadOfflineQueue(): Promise<QueuedOperation[]> {
  return readJson<QueuedOperation[]>(KEYS.OFFLINE_QUEUE, []);
}

export async function saveOfflineQueue(queue: QueuedOperation[]): Promise<void> {
  await writeJson(KEYS.OFFLINE_QUEUE, queue);
}

export async function loadCachedDashboard(): Promise<DashboardSummary | null> {
  return readJson<DashboardSummary | null>(KEYS.CACHE_DASHBOARD, null);
}

export async function saveCachedDashboard(data: DashboardSummary): Promise<void> {
  await writeJson(KEYS.CACHE_DASHBOARD, data);
}

export async function loadCachedWeeklySummary(): Promise<WeeklySummaryResponse | null> {
  return readJson<WeeklySummaryResponse | null>(KEYS.CACHE_WEEKLY, null);
}

export async function saveCachedWeeklySummary(data: WeeklySummaryResponse): Promise<void> {
  await writeJson(KEYS.CACHE_WEEKLY, data);
}

export async function loadCachedTransactions(): Promise<Transaction[]> {
  return readJson<Transaction[]>(KEYS.CACHE_TRANSACTIONS, []);
}

export async function saveCachedTransactions(data: Transaction[]): Promise<void> {
  await writeJson(KEYS.CACHE_TRANSACTIONS, data);
}

export async function loadCachedGoals(): Promise<Goal[]> {
  return readJson<Goal[]>(KEYS.CACHE_GOALS, []);
}

export async function saveCachedGoals(data: Goal[]): Promise<void> {
  await writeJson(KEYS.CACHE_GOALS, data);
}

export async function loadCachedConfig(): Promise<FinancialConfig | null> {
  return readJson<FinancialConfig | null>(KEYS.CACHE_CONFIG, null);
}

export async function saveCachedConfig(data: FinancialConfig): Promise<void> {
  await writeJson(KEYS.CACHE_CONFIG, data);
}
