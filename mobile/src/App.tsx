import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { StatusBar, Style } from '@capacitor/status-bar';
import Lenis from 'lenis';
import {
  AlertTriangle,
  CheckCircle2,
  Home,
  ListOrdered,
  PiggyBank,
  Settings,
  X,
} from 'lucide-react';
import { QuickEntryModal, type QuickEntryMode } from './components/QuickEntryModal';
import { RoundupModal } from './components/RoundupModal';
import { GoalsScreen } from './screens/GoalsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TransactionsScreen } from './screens/TransactionsScreen';
import { ApiClientError, FinanceApiClient } from './services/apiClient';
import { offlineQueue } from './services/offlineQueue';
import {
  DEFAULT_SERVER_URL,
  loadCachedConfig,
  loadCachedDashboard,
  loadCachedGoals,
  loadCachedTransactions,
  loadCachedWeeklySummary,
  loadServerSettings,
  saveCachedConfig,
  saveCachedDashboard,
  saveCachedGoals,
  saveCachedTransactions,
  saveCachedWeeklySummary,
  saveServerSettings,
} from './services/storage';
import type {
  Category,
  Currency,
  DashboardSummary,
  FinancialConfig,
  Goal,
  GoalCreatePayload,
  PendingRoundupPrompt,
  QueuedOperation,
  ServerSettings,
  Transaction,
  TransactionCreatePayload,
  WeeklySummaryResponse,
} from './types/api';
import { currentMonthIso, formatUsd, todayIsoDate } from './utils/format';

type TabKey = 'home' | 'transactions' | 'goals' | 'settings';

export function App({ initialClient }: { initialClient?: FinanceApiClient }) {
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const [serverSettings, setServerSettings] = useState<ServerSettings>({
    baseUrl: DEFAULT_SERVER_URL,
    apiKey: '',
  });
  const apiClient = useMemo(
    () => initialClient ?? new FinanceApiClient(serverSettings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialClient],
  );

  useEffect(() => {
    if (!initialClient) {
      apiClient.updateSettings(serverSettings);
    }
  }, [apiClient, initialClient, serverSettings]);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummaryResponse | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [financialConfig, setFinancialConfig] = useState<FinancialConfig | null>(null);
  const [pendingQueue, setPendingQueue] = useState<QueuedOperation[]>([]);

  const [loadingHome, setLoadingHome] = useState(false);
  const [loadingWeekly, setLoadingWeekly] = useState(false);
  const [loadingTx, setLoadingTx] = useState(false);
  const [loadingGoals, setLoadingGoals] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthIso());
  const [selectedCategory, setSelectedCategory] = useState<Category | ''>('');

  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickModalMode, setQuickModalMode] = useState<QuickEntryMode>('ai');

  const [roundupPrompt, setRoundupPrompt] = useState<PendingRoundupPrompt | null>(null);
  const [submittingRoundup, setSubmittingRoundup] = useState(false);

  const [authBanner, setAuthBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null);
  const [ready, setReady] = useState(false);

  const scrollWrapperRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((kind: 'ok' | 'error', message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Smooth scrolling via Lenis with clean unmount
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    ) {
      return;
    }
    const lenis = new Lenis({
      duration: 0.8,
      smoothWheel: true,
      touchMultiplier: 1.4,
    });
    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  // Configure native status bar if running in Capacitor Android
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Light }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#F6F4EF' }).catch(() => {});
    }
  }, []);

  const handleApiError = useCallback(
    (error: unknown, fallbackMessage: string) => {
      if (error instanceof ApiClientError) {
        if (error.isUnauthorized) {
          setAuthBanner(error.message);
          return;
        }
        if (!error.isNetworkError) {
          showToast('error', error.message);
        }
        return;
      }
      showToast('error', fallbackMessage);
    },
    [showToast],
  );

  const loadDashboardAndWeekly = useCallback(async () => {
    setLoadingHome(true);
    setLoadingWeekly(true);
    try {
      const dash = await apiClient.getDashboardSummary();
      setDashboard(dash);
      setAuthBanner(null);
      await saveCachedDashboard(dash);
    } catch (error) {
      handleApiError(error, 'No se pudo cargar tu resumen de hoy.');
    } finally {
      setLoadingHome(false);
    }

    try {
      const weekly = await apiClient.getWeeklySummary();
      setWeeklySummary(weekly);
      await saveCachedWeeklySummary(weekly);
    } catch {
      // Weekly summary is motivational; fallback text renders if unavailable
    } finally {
      setLoadingWeekly(false);
    }
  }, [apiClient, handleApiError]);

  const loadTransactionsList = useCallback(
    async (month = selectedMonth, category = selectedCategory) => {
      setLoadingTx(true);
      try {
        const res = await apiClient.listTransactions({
          month: month || undefined,
          category: category || undefined,
          limit: 100,
          offset: 0,
        });
        setTransactions(res.items);
        setAuthBanner(null);
        await saveCachedTransactions(res.items);
      } catch (error) {
        handleApiError(error, 'No se pudieron cargar los movimientos.');
      } finally {
        setLoadingTx(false);
      }
    },
    [apiClient, handleApiError, selectedCategory, selectedMonth],
  );

  const loadGoalsList = useCallback(async () => {
    setLoadingGoals(true);
    try {
      const list = await apiClient.listGoals();
      setGoals(list);
      setAuthBanner(null);
      await saveCachedGoals(list);
    } catch (error) {
      handleApiError(error, 'No se pudieron cargar las metas.');
    } finally {
      setLoadingGoals(false);
    }
  }, [apiClient, handleApiError]);

  const loadFinancialConfig = useCallback(async () => {
    try {
      const cfg = await apiClient.getConfig();
      setFinancialConfig(cfg);
      setAuthBanner(null);
      await saveCachedConfig(cfg);
    } catch (error) {
      handleApiError(error, 'No se pudo cargar la configuración financiera.');
    }
  }, [apiClient, handleApiError]);

  const refreshAllData = useCallback(async () => {
    await Promise.all([
      loadDashboardAndWeekly(),
      loadTransactionsList(),
      loadGoalsList(),
      loadFinancialConfig(),
    ]);
  }, [
    loadDashboardAndWeekly,
    loadFinancialConfig,
    loadGoalsList,
    loadTransactionsList,
  ]);

  const syncOfflineQueue = useCallback(async () => {
    setSyncingQueue(true);
    try {
      const summary = await offlineQueue.flush(apiClient);
      if (summary.authError) {
        setAuthBanner(summary.authError);
        return;
      }
      if (summary.syncedCount > 0) {
        showToast(
          'ok',
          `Se sincronizaron ${summary.syncedCount} registro(s) pendientes.`,
        );
        await refreshAllData();
        const candidate = summary.roundupPromptCandidates[0];
        if (candidate && candidate.suggested_roundup_usd > 0) {
          setRoundupPrompt({
            suggested_roundup_usd: candidate.suggested_roundup_usd,
            expense_description: candidate.description || 'tu gasto',
            exchange_rate: candidate.exchange_rate,
          });
        }
      }
    } finally {
      setSyncingQueue(false);
    }
  }, [apiClient, refreshAllData, showToast]);

  // Bootstrap local storage, cache, and offline queue subscription
  useEffect(() => {
    let active = true;
    const unsubscribeQueue = offlineQueue.subscribe((items) => {
      if (active) setPendingQueue(items);
    });

    (async () => {
      const [
        savedSettings,
        cachedDash,
        cachedWeekly,
        cachedTx,
        cachedGoals,
        cachedCfg,
      ] = await Promise.all([
        loadServerSettings(),
        loadCachedDashboard(),
        loadCachedWeeklySummary(),
        loadCachedTransactions(),
        loadCachedGoals(),
        loadCachedConfig(),
      ]);

      await offlineQueue.init();
      if (!active) return;

      setServerSettings(savedSettings);
      if (!initialClient) {
        apiClient.updateSettings(savedSettings);
      }
      if (cachedDash) setDashboard(cachedDash);
      if (cachedWeekly) setWeeklySummary(cachedWeekly);
      if (cachedTx.length) setTransactions(cachedTx);
      if (cachedGoals.length) setGoals(cachedGoals);
      if (cachedCfg) setFinancialConfig(cachedCfg);

      setReady(true);
    })();

    return () => {
      active = false;
      unsubscribeQueue();
    };
  }, [apiClient, initialClient]);

  // Initial fetch & queue flush once ready
  useEffect(() => {
    if (!ready) return;
    if (isOnline) {
      void syncOfflineQueue().then(() => refreshAllData());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Network listeners (browser + Capacitor Network plugin)
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void syncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let removeCapListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      Network.getStatus()
        .then((status) => setIsOnline(status.connected))
        .catch(() => {});
      Network.addListener('networkStatusChange', (status) => {
        setIsOnline(status.connected);
        if (status.connected) {
          void syncOfflineQueue();
        }
      })
        .then((handle) => {
          removeCapListener = () => {
            void handle.remove();
          };
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      removeCapListener?.();
    };
  }, [syncOfflineQueue]);

  // Reload transactions when filter changes
  useEffect(() => {
    if (!ready || !isOnline) return;
    void loadTransactionsList(selectedMonth, selectedCategory);
  }, [ready, isOnline, selectedMonth, selectedCategory, loadTransactionsList]);

  const exchangeRate =
    dashboard?.exchange_rate_ves_per_usd ||
    financialConfig?.exchange_rate_ves_per_usd ||
    0;

  const handleSubmitTransaction = async (
    payload: Omit<TransactionCreatePayload, 'client_id'>,
  ): Promise<boolean> => {
    try {
      const result = await offlineQueue.submitTransaction(apiClient, payload, isOnline);
      if (result.status === 'queued') {
        showToast(
          'ok',
          'Guardado sin internet. Se enviará automáticamente cuando vuelva la conexión.',
        );
        return true;
      }

      showToast('ok', 'Movimiento guardado correctamente.');
      await Promise.all([loadDashboardAndWeekly(), loadTransactionsList()]);

      const tx = result.transaction;
      if (tx && tx.type === 'expense' && tx.suggested_roundup_usd > 0) {
        setRoundupPrompt({
          suggested_roundup_usd: tx.suggested_roundup_usd,
          expense_description: tx.description || 'tu gasto',
          exchange_rate: tx.exchange_rate,
        });
      }
      return true;
    } catch (error) {
      handleApiError(error, 'No se pudo guardar el movimiento.');
      return false;
    }
  };

  const handleConfirmRoundup = async (goal: Goal) => {
    if (!roundupPrompt) return;
    setSubmittingRoundup(true);
    try {
      const result = await offlineQueue.submitGoalContribution(
        apiClient,
        goal.id,
        goal.name,
        {
          amount: roundupPrompt.suggested_roundup_usd,
          currency: 'USD',
          note: `Redondeo por ${roundupPrompt.expense_description}`,
          occurred_on: todayIsoDate(),
          is_roundup: true,
        },
        isOnline,
      );
      setRoundupPrompt(null);
      if (result.status === 'queued') {
        showToast(
          'ok',
          `Redondeo de ${formatUsd(roundupPrompt.suggested_roundup_usd)} en cola para "${goal.name}".`,
        );
      } else {
        showToast(
          'ok',
          `¡Listo! Ahorraste ${formatUsd(roundupPrompt.suggested_roundup_usd)} en "${goal.name}".`,
        );
        await Promise.all([loadGoalsList(), loadDashboardAndWeekly(), loadTransactionsList()]);
      }
    } catch (error) {
      handleApiError(error, 'No se pudo guardar el aporte de redondeo.');
    } finally {
      setSubmittingRoundup(false);
    }
  };

  const handleCreateGoal = async (payload: GoalCreatePayload): Promise<boolean> => {
    try {
      const created = await apiClient.createGoal(payload);
      setGoals((prev) => [created, ...prev]);
      showToast('ok', `Meta "${created.name}" creada.`);
      await loadGoalsList();
      return true;
    } catch (error) {
      handleApiError(error, 'No se pudo crear la meta.');
      return false;
    }
  };

  const handleContributeGoal = async (
    goal: Goal,
    input: { amount: number; currency: Currency; note?: string },
  ): Promise<boolean> => {
    try {
      const res = await offlineQueue.submitGoalContribution(
        apiClient,
        goal.id,
        goal.name,
        {
          amount: input.amount,
          currency: input.currency,
          exchange_rate:
            input.currency === 'VES' && exchangeRate > 0 ? exchangeRate : undefined,
          note: input.note || `Aporte a ${goal.name}`,
          occurred_on: todayIsoDate(),
          is_roundup: false,
        },
        isOnline,
      );
      if (res.status === 'queued') {
        showToast(
          'ok',
          'Abono guardado sin internet. Se sincronizará cuando vuelva la conexión.',
        );
      } else {
        showToast('ok', `Abono guardado en "${goal.name}".`);
        await Promise.all([loadGoalsList(), loadDashboardAndWeekly(), loadTransactionsList()]);
      }
      return true;
    } catch (error) {
      handleApiError(error, 'No se pudo registrar el abono.');
      return false;
    }
  };

  const handleSaveServerSettings = async (next: ServerSettings) => {
    const clean = await saveServerSettings(next);
    setServerSettings(clean);
    apiClient.updateSettings(clean);
    setAuthBanner(null);
  };

  const handleSaveFinancialConfig = async (next: FinancialConfig): Promise<boolean> => {
    try {
      const updated = await apiClient.updateConfig(next);
      setFinancialConfig(updated);
      await saveCachedConfig(updated);
      await loadDashboardAndWeekly();
      return true;
    } catch (error) {
      handleApiError(error, 'No se pudieron guardar los parámetros financieros.');
      return false;
    }
  };

  const navItems: Array<{ key: TabKey; label: string; icon: typeof Home }> = [
    { key: 'home', label: 'Inicio', icon: Home },
    { key: 'transactions', label: 'Movimientos', icon: ListOrdered },
    { key: 'goals', label: 'Metas', icon: PiggyBank },
    { key: 'settings', label: 'Ajustes', icon: Settings },
  ];

  return (
    <div ref={scrollWrapperRef} className="min-h-screen bg-[#F6F4EF] text-[#14181F]">
      {/* Top App Header */}
      <header className="safe-top-pad sticky top-0 z-30 border-b border-[#D8D1C3] bg-[#F6F4EF]/95 px-4 pb-3 backdrop-blur-sm">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <div>
            <p className="text-xl font-bold tracking-tight text-[#14181F]">Finanzas Mamá</p>
          </div>
          {pendingQueue.length > 0 && (
            <span className="font-mono-num rounded-lg border border-[#A5CDE8] bg-[#E5F2FA] px-2.5 py-1 text-xs font-bold text-[#0B4A73]">
              {pendingQueue.length} en cola
            </span>
          )}
        </div>
      </header>

      {/* Global 401 UNAUTHORIZED Alert */}
      {authBanner && (
        <div className="mx-auto max-w-xl px-4 pt-3">
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#B42318] bg-[#FEECEB] p-4 text-[#8A1C13]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={22} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              <p className="text-sm font-bold leading-snug">{authBanner}</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="rounded-xl border border-[#8A1C13] bg-[#FFFDF8] px-3.5 py-2 text-sm font-bold text-[#8A1C13]"
            >
              Ir a Ajustes
            </button>
          </div>
        </div>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed left-1/2 top-16 z-40 w-[92%] max-w-md -translate-x-1/2">
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 shadow-sm"
            style={{
              borderColor: toast.kind === 'ok' ? '#0B6E4F' : '#B42318',
              backgroundColor: toast.kind === 'ok' ? '#E3F3EC' : '#FEECEB',
              color: toast.kind === 'ok' ? '#084D37' : '#8A1C13',
            }}
          >
            <div className="flex items-center gap-2.5">
              {toast.kind === 'ok' ? (
                <CheckCircle2 size={20} strokeWidth={1.5} className="shrink-0" />
              ) : (
                <AlertTriangle size={20} strokeWidth={1.5} className="shrink-0" />
              )}
              <p className="text-sm font-bold">{toast.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Cerrar notificación"
              className="p-1"
            >
              <X size={18} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-xl px-4 pt-4 pb-28">
        {activeTab === 'home' && (
          <HomeScreen
            dashboard={dashboard}
            weeklySummary={weeklySummary}
            loading={loadingHome}
            weeklyLoading={loadingWeekly}
            isOnline={isOnline}
            pendingQueue={pendingQueue}
            syncingQueue={syncingQueue}
            onSyncNow={() => void syncOfflineQueue()}
            onRefresh={() => void loadDashboardAndWeekly()}
            onOpenQuickAI={() => {
              setQuickModalMode('ai');
              setQuickModalOpen(true);
            }}
            onOpenQuickManual={() => {
              setQuickModalMode('manual');
              setQuickModalOpen(true);
            }}
            onOpenTransactions={() => setActiveTab('transactions')}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsScreen
            transactions={transactions}
            loading={loadingTx}
            exchangeRate={exchangeRate}
            selectedMonth={selectedMonth}
            selectedCategory={selectedCategory}
            pendingQueue={pendingQueue}
            onChangeMonth={setSelectedMonth}
            onChangeCategory={setSelectedCategory}
            onRefresh={() => void loadTransactionsList()}
          />
        )}

        {activeTab === 'goals' && (
          <GoalsScreen
            goals={goals}
            loading={loadingGoals}
            exchangeRate={exchangeRate}
            pendingQueue={pendingQueue}
            onRefresh={() => void loadGoalsList()}
            onCreateGoal={handleCreateGoal}
            onContributeGoal={handleContributeGoal}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsScreen
            serverSettings={serverSettings}
            financialConfig={financialConfig}
            apiClient={apiClient}
            onSaveServerSettings={handleSaveServerSettings}
            onSaveFinancialConfig={handleSaveFinancialConfig}
          />
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav
        aria-label="Navegación principal"
        className="safe-bottom-nav fixed bottom-0 left-0 right-0 z-30 border-t border-[#D8D1C3] bg-[#FFFDF8]/95 px-2 pt-2 backdrop-blur-sm"
      >
        <div className="mx-auto grid max-w-xl grid-cols-4 gap-1">
          {navItems.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className="flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 transition-all duration-150 ease-out"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <Icon size={22} strokeWidth={1.5} />
                <span className="text-xs font-bold">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <QuickEntryModal
        open={quickModalOpen}
        initialMode={quickModalMode}
        apiClient={apiClient}
        exchangeRate={exchangeRate}
        isOnline={isOnline}
        onClose={() => setQuickModalOpen(false)}
        onSubmitTransaction={handleSubmitTransaction}
      />

      <RoundupModal
        prompt={roundupPrompt}
        goals={goals}
        submitting={submittingRoundup}
        onConfirm={handleConfirmRoundup}
        onDismiss={() => setRoundupPrompt(null)}
        onGoToGoals={() => setActiveTab('goals')}
      />
    </div>
  );
}

export default App;
