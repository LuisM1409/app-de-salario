import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, FinanceApiClient } from '../services/apiClient';
import { DEFAULT_SERVER_URL } from '../services/storage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('FinanceApiClient', () => {
  it('envía Content-Type y X-API-Key cuando hay API Key configurada', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ status: 'ok', database: 'connected' }),
    );
    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'secreto-mama-123' },
      fetchMock,
    );

    const health = await client.checkHealth();
    expect(health.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://tu-servidor.onrender.com/health');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('secreto-mama-123');
  });

  it('no envía X-API-Key cuando está vacío', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ status: 'ok' }));
    const client = new FinanceApiClient(
      { baseUrl: 'https://api.finanzas.test/', apiKey: '   ' },
      fetchMock,
    );

    await client.checkHealth();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.finanzas.test/health');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBeUndefined();
  });

  it('envía X-API-Key también en POST /transactions', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          id: 10,
          client_id: '11111111-1111-4111-8111-111111111111',
          type: 'expense',
          amount: 3.5,
          currency: 'USD',
          amount_usd: 3.5,
          exchange_rate: 1,
          category: 'comida',
          description: 'Café',
          occurred_on: '2026-12-12',
          goal_id: null,
          suggested_roundup_usd: 0.5,
          created_at: '2026-12-12T10:00:00Z',
        },
        201,
      ),
    );
    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'clave-post' },
      fetchMock,
    );

    await client.createTransaction({
      client_id: '11111111-1111-4111-8111-111111111111',
      type: 'expense',
      amount: 3.5,
      currency: 'USD',
      category: 'comida',
      description: 'Café',
      occurred_on: '2026-12-12',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://tu-servidor.onrender.com/transactions');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('clave-post');
    expect(JSON.parse(init.body as string).client_id).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('maneja 401 UNAUTHORIZED indicando revisar la clave en Ajustes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: 'Invalid API key' } },
        401,
      ),
    );
    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'mala-clave' },
      fetchMock,
    );

    await expect(client.getDashboardSummary()).rejects.toMatchObject({
      isUnauthorized: true,
      status: 401,
      code: 'UNAUTHORIZED',
      message: expect.stringContaining('Ajustes'),
    });
  });

  it('extrae error.message del formato estándar de error del backend', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 'AI_PARSE_UNAVAILABLE',
            message:
              'No se pudo interpretar el mensaje automáticamente. Puedes registrarlo de forma manual.',
          },
        },
        502,
      ),
    );
    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: '' },
      fetchMock,
    );

    try {
      await client.parseExpenseWithAI({
        text: 'pan',
        reference_date: '2026-12-12',
      });
      expect.unreachable('Debió lanzar ApiClientError');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      const apiErr = err as ApiClientError;
      expect(apiErr.code).toBe('AI_PARSE_UNAVAILABLE');
      expect(apiErr.message).toContain('No se pudo interpretar el mensaje automáticamente');
    }
  });

  it('envía reference_date al parsear gasto con IA', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        items: [
          {
            description: 'Café y pan',
            amount: 3.5,
            currency: 'USD',
            category: 'comida',
            occurred_on: '2026-12-12',
          },
        ],
      }),
    );
    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: '' },
      fetchMock,
    );

    const drafts = await client.parseExpenseWithAI({
      text: 'Café y pan $3.50',
      reference_date: '2026-12-12',
      default_currency: 'USD',
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0].amount).toBe(3.5);
    expect(drafts[0].category).toBe('comida');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.reference_date).toBe('2026-12-12');
  });
});
