import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { FinanceApiClient } from '../services/apiClient';
import { DEFAULT_SERVER_URL } from '../services/storage';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Flujos críticos de Finanzas Mamá', () => {
  it('muestra presupuesto diario seguro, hace fallback de IA a manual conservando texto y ofrece redondeo', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';

      if (url.endsWith('/dashboard/summary')) {
        return jsonRes({
          available_balance_usd: 120.5,
          available_balance_ves: 6266.0,
          safe_daily_budget_usd: 15.25,
          safe_daily_budget_ves: 793.0,
          days_until_next_payday: 8,
          exchange_rate_ves_per_usd: 52.0,
          income_usd: 300.0,
          expenses_usd: 150.0,
          goal_contributions_usd: 29.5,
          goals_saved_total_usd: 45.0,
          recent_transactions: [],
        });
      }
      if (url.endsWith('/ai/weekly-summary')) {
        return jsonRes({
          summary: 'Vas muy bien esta semana cuidando los gastos del hogar.',
          generated_at: '2026-12-12T10:00:00Z',
        });
      }
      if (url.includes('/transactions') && method === 'GET') {
        return jsonRes({ items: [], total: 0, offset: 0, limit: 100 });
      }
      if (url.endsWith('/goals') && method === 'GET') {
        return jsonRes([
          {
            id: 7,
            name: 'Fondo Tranquilidad',
            target_amount_usd: 100.0,
            current_amount_usd: 20.0,
            remaining_amount_usd: 80.0,
            progress_percent: 20.0,
            completed: false,
          },
        ]);
      }
      if (url.endsWith('/config') && method === 'GET') {
        return jsonRes({
          base_salary: 300.0,
          salary_currency: 'USD',
          pay_cycle: 'biweekly',
          next_payday: '2026-12-20',
          exchange_rate_ves_per_usd: 52.0,
          fixed_payments_reserve_usd: 50.0,
        });
      }
      if (url.endsWith('/ai/parse-expense') && method === 'POST') {
        return jsonRes(
          {
            error: {
              code: 'AI_PARSE_UNAVAILABLE',
              message:
                'No se pudo interpretar el mensaje automáticamente. Puedes registrarlo de forma manual.',
            },
          },
          502,
        );
      }
      if (url.endsWith('/transactions') && method === 'POST') {
        const body = JSON.parse(init?.body as string);
        return jsonRes(
          {
            id: 101,
            client_id: body.client_id,
            type: body.type,
            amount: body.amount,
            currency: body.currency,
            amount_usd: body.amount,
            exchange_rate: 1,
            category: body.category,
            description: body.description,
            occurred_on: body.occurred_on,
            goal_id: null,
            suggested_roundup_usd: 0.27,
            created_at: '2026-12-12T10:15:00Z',
          },
          201,
        );
      }
      if (url.endsWith('/goals/7/contribute') && method === 'POST') {
        const body = JSON.parse(init?.body as string);
        return jsonRes(
          {
            id: 102,
            client_id: body.client_id,
            type: 'goal_contribution',
            amount: body.amount,
            currency: body.currency,
            amount_usd: body.amount,
            exchange_rate: 1,
            category: 'otros',
            description: body.note,
            occurred_on: body.occurred_on,
            goal_id: 7,
            suggested_roundup_usd: 0,
            created_at: '2026-12-12T10:16:00Z',
          },
          201,
        );
      }
      return jsonRes({});
    });

    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'mi-clave' },
      fetchMock,
    );

    render(<App initialClient={client} />);

    // Verifica tarjetas de Inicio
    await waitFor(() => {
      expect(screen.getByText('$15.25')).toBeInTheDocument();
    });
    expect(screen.getByText('8 días')).toBeInTheDocument();
    expect(screen.getByText(/Vas muy bien esta semana/i)).toBeInTheDocument();

    // Abre "Anotar rápido"
    fireEvent.click(screen.getByRole('button', { name: /Anotar rápido/i }));
    const textarea = screen.getByLabelText(/¿Qué compraste o pagaste\?/i);
    fireEvent.change(textarea, { target: { value: 'Café con pan' } });
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    // Al fallar IA con AI_PARSE_UNAVAILABLE, cambia a manual conservando el texto
    await waitFor(() => {
      expect(screen.getByLabelText(/Nota o descripción/i)).toHaveValue('Café con pan');
    });

    // Completa el monto en manual y guarda
    fireEvent.change(screen.getByLabelText(/Monto/i), { target: { value: '3.73' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar movimiento/i }));

    // Aparece diálogo de redondeo automático ($0.27)
    await waitFor(() => {
      expect(screen.getByText(/¿Quieres ahorrar los/i)).toBeInTheDocument();
    });

    // Acepta ahorrar el redondeo en la meta
    fireEvent.click(screen.getByRole('button', { name: /Sí, ahorrar \$0\.27/i }));

    await waitFor(() => {
      const transactionCall = fetchMock.mock.calls.find(
        ([reqUrl, init]) =>
          String(reqUrl).endsWith('/transactions') && init?.method === 'POST',
      );
      const contribCall = fetchMock.mock.calls.find(([reqUrl]) =>
        String(reqUrl).endsWith('/goals/7/contribute'),
      );
      expect(transactionCall).toBeDefined();
      expect(contribCall).toBeDefined();
      const transactionBody = JSON.parse(transactionCall![1]!.body as string);
      const body = JSON.parse(contribCall![1]!.body as string);
      expect(body.is_roundup).toBe(true);
      expect(body.amount).toBe(0.27);
      expect(transactionBody.client_id).toMatch(UUID_V4_REGEX);
      expect(body.client_id).toMatch(UUID_V4_REGEX);
      expect(body.client_id).not.toBe(transactionBody.client_id);
    });
  });

  it('pasa a manual y pide revisar la API Key cuando la IA responde 401', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';

      if (url.endsWith('/dashboard/summary')) {
        return jsonRes({
          available_balance_usd: 120.5,
          available_balance_ves: 6266.0,
          safe_daily_budget_usd: 15.25,
          safe_daily_budget_ves: 793.0,
          days_until_next_payday: 8,
          exchange_rate_ves_per_usd: 52.0,
          income_usd: 300.0,
          expenses_usd: 150.0,
          goal_contributions_usd: 29.5,
          goals_saved_total_usd: 45.0,
          recent_transactions: [],
        });
      }
      if (url.endsWith('/ai/weekly-summary')) {
        return jsonRes({
          summary: 'Semana tranquila.',
          generated_at: '2026-12-12T10:00:00Z',
        });
      }
      if (url.includes('/transactions') && method === 'GET') {
        return jsonRes({ items: [], total: 0, offset: 0, limit: 100 });
      }
      if (url.endsWith('/goals') && method === 'GET') {
        return jsonRes([]);
      }
      if (url.endsWith('/config') && method === 'GET') {
        return jsonRes({
          base_salary: 300.0,
          salary_currency: 'USD',
          pay_cycle: 'biweekly',
          next_payday: '2026-12-20',
          exchange_rate_ves_per_usd: 52.0,
          fixed_payments_reserve_usd: 50.0,
        });
      }
      if (url.endsWith('/ai/parse-expense') && method === 'POST') {
        return jsonRes(
          { error: { code: 'UNAUTHORIZED', message: 'Clave inválida' } },
          401,
        );
      }
      return jsonRes({});
    });

    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'clave-vencida' },
      fetchMock,
    );

    render(<App initialClient={client} />);

    await waitFor(() => {
      expect(screen.getByText('$15.25')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Anotar rápido/i }));
    fireEvent.change(screen.getByLabelText(/¿Qué compraste o pagaste\?/i), {
      target: { value: 'Mercado del día' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Nota o descripción/i)).toHaveValue('Mercado del día');
      expect(screen.getByText(/Revisa la API Key en Ajustes/i)).toBeInTheDocument();
    });
  });

  it('muestra alerta clara cuando el servidor responde 401 UNAUTHORIZED', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonRes(
        { error: { code: 'UNAUTHORIZED', message: 'API key inválida' } },
        401,
      ),
    );
    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'incorrecta' },
      fetchMock,
    );

    render(<App initialClient={client} />);

    await waitFor(() => {
      expect(screen.getByText(/Revisa la API Key en Ajustes/i)).toBeInTheDocument();
    });
  });

  it('permite filtrar movimientos, ver badge offline y probar conexión en Ajustes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      if (url.endsWith('/health') && method === 'GET') {
        return jsonRes({ status: 'ok', database: 'sqlite' });
      }
      if (url.endsWith('/dashboard/summary')) {
        return jsonRes({
          available_balance_usd: 50,
          available_balance_ves: 2600,
          safe_daily_budget_usd: 5,
          safe_daily_budget_ves: 260,
          days_until_next_payday: 10,
          exchange_rate_ves_per_usd: 52,
          income_usd: 100,
          expenses_usd: 50,
          goal_contributions_usd: 0,
          goals_saved_total_usd: 0,
          recent_transactions: [],
        });
      }
      if (url.includes('/transactions')) {
        return jsonRes({
          items: [
            {
              id: 1,
              client_id: '11111111-1111-4111-8111-111111111111',
              type: 'expense',
              amount: 520,
              currency: 'VES',
              amount_usd: 10,
              exchange_rate: 52,
              category: 'comida',
              description: 'Arepera',
              occurred_on: '2026-12-12',
              goal_id: null,
              suggested_roundup_usd: 0,
              created_at: '2026-12-12T10:00:00Z',
            },
          ],
          total: 1,
          offset: 0,
          limit: 100,
        });
      }
      if (url.endsWith('/goals')) return jsonRes([]);
      if (url.endsWith('/config')) {
        return jsonRes({
          base_salary: 200,
          salary_currency: 'USD',
          pay_cycle: 'biweekly',
          next_payday: '2026-12-20',
          exchange_rate_ves_per_usd: 52,
          fixed_payments_reserve_usd: 30,
        });
      }
      return jsonRes({ summary: 'Todo en orden.', generated_at: '2026-12-12T10:00:00Z' });
    });

    const client = new FinanceApiClient(
      { baseUrl: DEFAULT_SERVER_URL, apiKey: 'ok' },
      fetchMock,
    );

    render(<App initialClient={client} />);

    // Ir a Movimientos y filtrar por categoría comida
    fireEvent.click(screen.getByRole('button', { name: /Movimientos/i }));
    await waitFor(() => {
      expect(screen.getByText('Arepera')).toBeInTheDocument();
    });
    expect(screen.getByText(/≈ \$10\.00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Comida' }));
    await waitFor(() => {
      const filteredCall = fetchMock.mock.calls.find(([reqUrl]) =>
        String(reqUrl).includes('category=comida'),
      );
      expect(filteredCall).toBeDefined();
    });

    // Ir a Ajustes, editar URL/clave y probar conexión con los valores visibles
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/i }));
    fireEvent.change(screen.getByLabelText(/URL del servidor/i), {
      target: { value: 'https://servidor-nuevo.onrender.com' },
    });
    fireEvent.change(screen.getByLabelText('API Key (X-API-Key)'), {
      target: { value: 'clave-recien-editada' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Probar conexión/i }));

    await waitFor(() => {
      expect(screen.getByText(/Conexión exitosa/i)).toBeInTheDocument();
      const healthCall = fetchMock.mock.calls.find(([reqUrl]) =>
        String(reqUrl).endsWith('/health'),
      );
      expect(healthCall).toBeDefined();
      expect(String(healthCall![0])).toBe('https://servidor-nuevo.onrender.com/health');
      expect(
        (healthCall![1]!.headers as Record<string, string>)['X-API-Key'],
      ).toBe('clave-recien-editada');
    });
  });
});
