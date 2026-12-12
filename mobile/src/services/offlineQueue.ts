import type {
  GoalContributionPayload,
  QueuedOperation,
  Transaction,
  TransactionCreatePayload,
} from '../types/api';
import { generateUuidV4 } from '../utils/format';
import { ApiClientError, type FinanceApiClient } from './apiClient';
import { loadOfflineQueue, saveOfflineQueue } from './storage';

export interface SubmitTransactionResult {
  status: 'synced' | 'queued';
  clientId: string;
  transaction?: Transaction;
  queuedOperation?: QueuedOperation;
}

export interface SubmitContributionResult {
  status: 'synced' | 'queued';
  clientId: string;
  queuedOperation?: QueuedOperation;
}

export interface SyncQueueSummary {
  syncedCount: number;
  remainingCount: number;
  roundupPromptCandidates: Transaction[];
  authError?: string;
  lastError?: string;
}

export class OfflineQueueService {
  private queue: QueuedOperation[] = [];
  private initialized = false;
  private syncing = false;
  private listeners = new Set<(queue: QueuedOperation[]) => void>();

  async init(): Promise<QueuedOperation[]> {
    if (!this.initialized) {
      this.queue = await loadOfflineQueue();
      this.initialized = true;
    }
    return this.getQueue();
  }

  getQueue(): QueuedOperation[] {
    return [...this.queue];
  }

  subscribe(listener: (queue: QueuedOperation[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getQueue());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async persistAndNotify(): Promise<void> {
    await saveOfflineQueue(this.queue);
    const snapshot = this.getQueue();
    this.listeners.forEach((listener) => listener(snapshot));
  }

  async submitTransaction(
    client: FinanceApiClient,
    input: Omit<TransactionCreatePayload, 'client_id'> & { client_id?: string },
    isOnline: boolean,
  ): Promise<SubmitTransactionResult> {
    await this.init();
    const clientId = input.client_id || generateUuidV4();
    const payload: TransactionCreatePayload = {
      ...input,
      client_id: clientId,
    };

    if (!isOnline) {
      const op = await this.enqueueTransaction(payload, 'Sin conexión a internet');
      return { status: 'queued', clientId, queuedOperation: op };
    }

    try {
      const tx = await client.createTransaction(payload);
      return { status: 'synced', clientId, transaction: tx };
    } catch (error) {
      if (error instanceof ApiClientError && error.isNetworkError) {
        const op = await this.enqueueTransaction(payload, error.message);
        return { status: 'queued', clientId, queuedOperation: op };
      }
      throw error;
    }
  }

  async submitGoalContribution(
    client: FinanceApiClient,
    goalId: number,
    goalName: string,
    input: Omit<GoalContributionPayload, 'client_id'> & { client_id?: string },
    isOnline: boolean,
  ): Promise<SubmitContributionResult> {
    await this.init();
    const clientId = input.client_id || generateUuidV4();
    const payload: GoalContributionPayload = {
      ...input,
      client_id: clientId,
    };

    if (!isOnline) {
      const op = await this.enqueueContribution(
        goalId,
        goalName,
        payload,
        'Sin conexión a internet',
      );
      return { status: 'queued', clientId, queuedOperation: op };
    }

    try {
      await client.contributeToGoal(goalId, payload);
      return { status: 'synced', clientId };
    } catch (error) {
      if (error instanceof ApiClientError && error.isNetworkError) {
        const op = await this.enqueueContribution(goalId, goalName, payload, error.message);
        return { status: 'queued', clientId, queuedOperation: op };
      }
      throw error;
    }
  }

  private async enqueueTransaction(
    payload: TransactionCreatePayload,
    reason?: string,
  ): Promise<QueuedOperation> {
    const op: QueuedOperation = {
      id: payload.client_id,
      kind: 'transaction',
      client_id: payload.client_id,
      payload,
      created_at: new Date().toISOString(),
      attempts: 0,
      last_error: reason,
    };
    this.queue = [...this.queue, op];
    await this.persistAndNotify();
    return op;
  }

  private async enqueueContribution(
    goalId: number,
    goalName: string,
    payload: GoalContributionPayload,
    reason?: string,
  ): Promise<QueuedOperation> {
    const op: QueuedOperation = {
      id: payload.client_id,
      kind: 'goal_contribution',
      client_id: payload.client_id,
      goal_id: goalId,
      goal_name: goalName,
      payload,
      created_at: new Date().toISOString(),
      attempts: 0,
      last_error: reason,
    };
    this.queue = [...this.queue, op];
    await this.persistAndNotify();
    return op;
  }

  async removeOperation(clientId: string): Promise<void> {
    await this.init();
    this.queue = this.queue.filter((item) => item.client_id !== clientId);
    await this.persistAndNotify();
  }

  async flush(client: FinanceApiClient): Promise<SyncQueueSummary> {
    await this.init();
    if (this.syncing || this.queue.length === 0) {
      return {
        syncedCount: 0,
        remainingCount: this.queue.length,
        roundupPromptCandidates: [],
      };
    }

    this.syncing = true;
    let syncedCount = 0;
    const roundupCandidates: Transaction[] = [];
    let authError: string | undefined;
    let lastError: string | undefined;

    try {
      const pending = [...this.queue];
      for (const op of pending) {
        try {
          if (op.kind === 'transaction') {
            // Reuse the EXACT stored client_id for idempotency across retries
            const tx = await client.createTransaction(op.payload as TransactionCreatePayload);
            if (tx.type === 'expense' && tx.suggested_roundup_usd > 0) {
              roundupCandidates.push(tx);
            }
          } else if (op.kind === 'goal_contribution' && op.goal_id) {
            await client.contributeToGoal(
              op.goal_id,
              op.payload as GoalContributionPayload,
            );
          }

          this.queue = this.queue.filter((item) => item.client_id !== op.client_id);
          syncedCount += 1;
          await this.persistAndNotify();
        } catch (error) {
          const updatedAttempts = op.attempts + 1;
          const message =
            error instanceof Error ? error.message : 'No se pudo sincronizar este registro.';

          if (error instanceof ApiClientError && error.isUnauthorized) {
            authError = error.message;
            this.queue = this.queue.map((item) =>
              item.client_id === op.client_id
                ? { ...item, attempts: updatedAttempts, last_error: error.message }
                : item,
            );
            await this.persistAndNotify();
            break;
          }

          if (error instanceof ApiClientError && error.status === 409) {
            // Idempotency conflict means server already has this client_id
            this.queue = this.queue.filter((item) => item.client_id !== op.client_id);
            syncedCount += 1;
            await this.persistAndNotify();
            continue;
          }

          this.queue = this.queue.map((item) =>
            item.client_id === op.client_id
              ? { ...item, attempts: updatedAttempts, last_error: message }
              : item,
          );
          await this.persistAndNotify();
          lastError = message;

          if (error instanceof ApiClientError && error.isNetworkError) {
            break;
          }
        }
      }

      return {
        syncedCount,
        remainingCount: this.queue.length,
        roundupPromptCandidates: roundupCandidates,
        authError,
        lastError,
      };
    } finally {
      this.syncing = false;
    }
  }
}

export const offlineQueue = new OfflineQueueService();
