import { describe, expect, it, vi } from 'vitest';
import { FinanceApiClient } from '../services/apiClient';
import { OfflineQueueService } from '../services/offlineQueue';
import { DEFAULT_SERVER_URL, loadOfflineQueue } from '../services/storage';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('OfflineQueueService (Idempotencia con client_id)', () => {
  it('genera UUID v4, guarda en cola offline y reintenta con el MISMO client_id', async () => {
    const queueService = new OfflineQueueService();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 42,
            client_id: 'placeholder',
            type: 'expense',
            amount: 4.73,
            currency: 'USD',
            amount_usd: 4.73,
            exchange_rate: 1,
            category: 'comida',
            description: 'Panadería',
            occurred_on: '2026-12-12',
            goal_id: null,
            suggested_roundup_usd: 0.27,
            created_at: '2026-12-12T10:00:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'clave' },
      fetchMock,
    );

    // Primer intento falla por red -> se encola localmente
    const submitResult = await queueService.submitTransaction(
      client,
      {
        type: 'expense',
        amount: 4.73,
        currency: 'USD',
        category: 'comida',
        description: 'Panadería',
        occurred_on: '2026-12-12',
      },
      true,
    );

    expect(submitResult.status).toBe('queued');
    expect(submitResult.clientId).toMatch(UUID_V4_REGEX);

    const persisted = await loadOfflineQueue();
    expect(persisted).toHaveLength(1);
    expect(persisted[0].client_id).toBe(submitResult.clientId);

    // Segundo intento (reconexión) -> debe enviar exactamente el mismo client_id
    const summary = await queueService.flush(client);
    expect(summary.syncedCount).toBe(1);
    expect(summary.remainingCount).toBe(0);
    expect(summary.roundupPromptCandidates).toHaveLength(1);
    expect(summary.roundupPromptCandidates[0].suggested_roundup_usd).toBe(0.27);

    const firstSentBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    const retrySentBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
    expect(firstSentBody.client_id).toBe(submitResult.clientId);
    expect(retrySentBody.client_id).toBe(submitResult.clientId);
  });

  it('encola aporte a meta offline y lo sincroniza conservando is_roundup y client_id', async () => {
    const queueService = new OfflineQueueService();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 99,
          client_id: 'same',
          type: 'goal_contribution',
          amount: 0.27,
          currency: 'USD',
          amount_usd: 0.27,
          exchange_rate: 1,
          category: 'otros',
          description: 'Redondeo',
          occurred_on: '2026-12-12',
          goal_id: 3,
          suggested_roundup_usd: 0,
          created_at: '2026-12-12T10:05:00Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: '' },
      fetchMock,
    );

    const queued = await queueService.submitGoalContribution(
      client,
      3,
      'Fondo de salud',
      {
        amount: 0.27,
        currency: 'USD',
        is_roundup: true,
        occurred_on: '2026-12-12',
      },
      false, // offline
    );

    expect(queued.status).toBe('queued');
    expect(queued.clientId).toMatch(UUID_V4_REGEX);

    const summary = await queueService.flush(client);
    expect(summary.syncedCount).toBe(1);
    expect(summary.remainingCount).toBe(0);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/goals/3/contribute');
    const body = JSON.parse(init.body as string);
    expect(body.client_id).toBe(queued.clientId);
    expect(body.is_roundup).toBe(true);
    expect(body.amount).toBe(0.27);
  });

  it('reutiliza el UUID de un aporte a meta después de un fallo de red', async () => {
    const queueService = new OfflineQueueService();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 100,
            client_id: 'server-response',
            type: 'goal_contribution',
            amount: 1.0,
            currency: 'USD',
            amount_usd: 1.0,
            exchange_rate: 1,
            category: 'otros',
            description: 'Aporte redondeo',
            occurred_on: '2026-12-12',
            goal_id: 7,
            suggested_roundup_usd: 0,
            created_at: '2026-12-12T10:05:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'clave' },
      fetchMock,
    );

    const firstTry = await queueService.submitGoalContribution(
      client,
      7,
      'Fondo Tranquilidad',
      {
        amount: 1,
        currency: 'USD',
        is_roundup: true,
        occurred_on: '2026-12-12',
      },
      true,
    );

    expect(firstTry.status).toBe('queued');
    expect(firstTry.clientId).toMatch(UUID_V4_REGEX);

    const retrySummary = await queueService.flush(client);
    expect(retrySummary.syncedCount).toBe(1);
    expect(retrySummary.remainingCount).toBe(0);

    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    const retryBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
    expect(firstBody.client_id).toBe(firstTry.clientId);
    expect(retryBody.client_id).toBe(firstTry.clientId);
  });
});
