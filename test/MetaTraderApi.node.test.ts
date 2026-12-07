import { describe, expect, it } from 'vitest';
import type { IDataObject } from 'n8n-workflow';

import { MetaTraderApi } from '../nodes/MetaTraderApi/MetaTraderApi.node';
import { deriveClientOrderId } from '../nodes/MetaTraderApi/GenericFunctions';
import { ACCOUNT, executeContext, ok, requestOf, type MockResponse } from './helpers';

const node = new MetaTraderApi();

async function run(params: IDataObject, responses: Array<MockResponse | Error>, opts = {}) {
	const { ctx, http } = executeContext(params, responses, opts);
	const out = await node.execute.call(ctx);
	return { json: out[0].map((item) => item.json), out: out[0], http };
}

const ORDER = {
	ticket: 123456789,
	symbol: 'EURUSD',
	orderType: 'Buy',
	lots: 0.1,
	openPrice: 1.08734,
	state: 10009,
};

describe('description', () => {
	it('uses the credential and is usable as a tool', () => {
		expect(node.description.credentials).toEqual([{ name: 'metaTraderApi', required: true }]);
		expect(node.description.usableAsTool).toBe(true);
	});

	it('never says "terminal" in user-facing text', () => {
		expect(JSON.stringify(node.description).toLowerCase()).not.toContain('terminal');
	});
});

describe('account', () => {
	it('gets the summary', async () => {
		const { json, http } = await run(
			{ resource: 'account', operation: 'getSummary', accountId: ACCOUNT },
			[ok({ balance: 1000, equity: 1001.5, currency: 'USD' })],
		);
		const req = requestOf(http);
		expect(http.mock.calls[0][0]).toBe('metaTraderApi');
		expect(req.method).toBe('GET');
		expect(req.url).toBe('https://api.metatraderapi.net/AccountSummary');
		expect(req.qs).toEqual({ id: ACCOUNT });
		expect(json).toEqual([{ balance: 1000, equity: 1001.5, currency: 'USD' }]);
	});

	it('gets the details', async () => {
		const { json, http } = await run(
			{ resource: 'account', operation: 'getDetails', accountId: ACCOUNT },
			[ok({ login: 12345678, server: 'Broker-Demo', marginMode: 'hedging' })],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/AccountDetails');
		expect(json[0].login).toBe(12345678);
	});

	it('requires an account id', async () => {
		await expect(
			run({ resource: 'account', operation: 'getSummary', accountId: '' }, []),
		).rejects.toThrow('Account ID is required');
	});
});

describe('connection', () => {
	it('gets the state of one account', async () => {
		const { json, http } = await run(
			{ resource: 'connection', operation: 'getState', accountId: ACCOUNT },
			[ok({ id: ACCOUNT, status: 'ACTIVE', connected: true })],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/ConnectState');
		expect(requestOf(http).qs).toEqual({ id: ACCOUNT });
		expect(json).toEqual([{ id: ACCOUNT, status: 'ACTIVE', connected: true }]);
	});

	it('gets the state of all accounts as items', async () => {
		const { json, http } = await run(
			{ resource: 'connection', operation: 'getState', accountId: '' },
			[
				ok({
					connections: [
						{ id: 'a', status: 'ACTIVE' },
						{ id: 'b', status: 'ERROR' },
					],
				}),
			],
		);
		expect(requestOf(http).qs).toEqual({});
		expect(json.map((j) => j.id)).toEqual(['a', 'b']);
	});

	it('checks the broker connection', async () => {
		const { json, http } = await run(
			{ resource: 'connection', operation: 'check', accountId: ACCOUNT },
			[ok(false)],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/CheckConnect');
		expect(json).toEqual([{ accountId: ACCOUNT, connected: false }]);
	});
});

describe('positions and pending orders', () => {
	const opened = [
		{ ticket: 1, orderType: 'Buy' },
		{ ticket: 2, orderType: 'SellLimit' },
		{ ticket: 3, orderType: 1 },
		{ ticket: 4, orderType: 4 },
	];

	it('lists open positions only', async () => {
		const { json, http } = await run(
			{ resource: 'position', operation: 'getAll', accountId: ACCOUNT, returnAll: true },
			[ok(opened)],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/OpenedOrders');
		expect(json.map((j) => j.ticket)).toEqual([1, 3]);
	});

	it('lists pending orders only, with a limit', async () => {
		const { json } = await run(
			{
				resource: 'order',
				operation: 'getPending',
				accountId: ACCOUNT,
				returnAll: false,
				limit: 1,
			},
			[ok(opened)],
		);
		expect(json.map((j) => j.ticket)).toEqual([2]);
	});
});

describe('order history', () => {
	it('sends the range as UTC and returns the orders as items', async () => {
		const { json, http } = await run(
			{
				resource: 'order',
				operation: 'getHistory',
				accountId: ACCOUNT,
				from: '2026-10-01T00:00:00',
				to: '2026-10-02T12:30:00.000+02:00',
				returnAll: true,
			},
			[ok({ orders: [{ ticket: 9 }, { ticket: 10 }], partialResponse: false })],
		);
		const req = requestOf(http);
		expect(req.url).toBe('https://api.metatraderapi.net/OrderHistory');
		expect(req.qs).toEqual({
			id: ACCOUNT,
			from: '2026-10-01T00:00:00Z',
			to: '2026-10-02T10:30:00Z',
		});
		expect(json).toEqual([{ ticket: 9 }, { ticket: 10 }]);
	});

	it('rejects an invalid date', async () => {
		await expect(
			run(
				{
					resource: 'order',
					operation: 'getHistory',
					accountId: ACCOUNT,
					from: 'yesterday',
					to: '2026-10-02',
				},
				[],
			),
		).rejects.toThrow('not a valid date');
	});
});

describe('order send (trading)', () => {
	const base = {
		resource: 'order',
		operation: 'send',
		accountId: ACCOUNT,
		symbol: 'EURUSD',
		orderType: 'Buy',
		volume: 0.1,
	};

	it('places a market order with a derived client order id', async () => {
		const { json, http } = await run(
			{
				...base,
				sendOptions: { stoploss: 1.08, takeprofit: 1.095, expertId: 42, comment: 'bot-1' },
			},
			[ok(ORDER)],
			{ executionId: '555', runIndex: 2 },
		);
		const req = requestOf(http);
		expect(req.url).toBe('https://api.metatraderapi.net/OrderSend');
		const expectedId = deriveClientOrderId('555', '6f1c2d3e-0000-4000-8000-000000000001', 2, 0);
		expect(req.qs).toEqual({
			id: ACCOUNT,
			symbol: 'EURUSD',
			operation: 'Buy',
			volume: '0.1',
			stoploss: '1.08',
			takeprofit: '1.095',
			expertId: '42',
			comment: 'bot-1',
			clientOrderId: expectedId,
		});
		expect(req.qs).not.toHaveProperty('price');
		expect(json[0]).toMatchObject({ ticket: 123456789, done: true, clientOrderId: expectedId });
		expect(json[0].stateDescription).toBe('Request completed');
	});

	it('derives the same id for a retry and a new one for another run or item', () => {
		const a = deriveClientOrderId('7', 'node', 0, 0);
		expect(a).toBe(deriveClientOrderId('7', 'node', 0, 0));
		expect(a).not.toBe(deriveClientOrderId('7', 'node', 1, 0));
		expect(a).not.toBe(deriveClientOrderId('7', 'node', 0, 1));
		expect(a).not.toBe(deriveClientOrderId('8', 'node', 0, 0));
		expect(a).toMatch(/^[A-Za-z0-9_.:-]{1,64}$/);
	});

	it('sends price and stop-limit price for a pending stop-limit order, and a given client order id', async () => {
		const { http } = await run(
			{
				...base,
				orderType: 'BuyStopLimit',
				price: 1.1,
				stopLimitPrice: 1.099,
				sendOptions: { clientOrderId: 'sig-7781', expiration: '2026-12-31T23:00:00Z' },
			},
			[ok(ORDER)],
		);
		expect(requestOf(http).qs).toMatchObject({
			operation: 'BuyStopLimit',
			price: '1.1',
			stopLimitPrice: '1.099',
			clientOrderId: 'sig-7781',
			expiration: '2026-12-31T23:00:00Z',
		});
	});

	it('rejects an invalid client order id before sending', async () => {
		const { ctx, http } = executeContext(
			{ ...base, sendOptions: { clientOrderId: 'bad id!' } },
			[],
		);
		await expect(node.execute.call(ctx)).rejects.toThrow('Client Order ID');
		expect(http).not.toHaveBeenCalled();
	});

	it('fails on a broker refusal (HTTP 200, state != 10009) by default', async () => {
		await expect(run(base, [ok({ ...ORDER, ticket: 0, state: 10019 })])).rejects.toThrow(
			'The broker refused the request: state 10019 (Not enough money)',
		);
	});

	it('returns the refusal as an item when Error on Broker Refusal is off', async () => {
		const { json } = await run({ ...base, errorOnRefusal: false }, [
			ok({ ...ORDER, state: 10018 }),
		]);
		expect(json[0]).toMatchObject({
			done: false,
			state: 10018,
			stateDescription: 'Market is closed',
		});
	});

	it('never retries a trade and says it may have been executed on a network failure', async () => {
		const { ctx, http } = executeContext(base, [new Error('socket hang up'), ok(ORDER)]);
		await expect(node.execute.call(ctx)).rejects.toThrow('the order may have been executed');
		expect(http).toHaveBeenCalledTimes(1);
	});

	it('reports 503 TIMEOUT on a trade as may-have-executed, without retrying', async () => {
		const { ctx, http } = executeContext(base, [
			{
				statusCode: 503,
				body: { error: 'TIMEOUT', message: 'no answer in time' },
				headers: { 'retry-after': '5' },
			},
			ok(ORDER),
		]);
		const err = await node.execute.call(ctx).catch((e: Error) => e);
		expect(err).toBeInstanceOf(Error);
		expect((err as Error).message).toContain('HTTP 503, TIMEOUT');
		expect((err as Error).message).toContain('may have been executed');
		expect(http).toHaveBeenCalledTimes(1);
	});

	it('reports a not-sent error with neutral wording', async () => {
		const { ctx } = executeContext(base, [
			{
				statusCode: 503,
				body: {
					error: 'TERMINAL_UNREACHABLE',
					message: 'terminal could not be reached',
					retryable: true,
				},
			},
		]);
		const err = (await node.execute.call(ctx).catch((e: Error) => e)) as Error & {
			description?: string;
		};
		expect(err.message).toContain('CONNECTION_UNREACHABLE');
		expect(err.message).not.toContain('may have been executed');
		expect(`${err.message} ${err.description}`.toLowerCase()).not.toContain('terminal');
		expect(err.description).toContain('The order was not sent.');
	});

	it('reports 409 IDEMPOTENCY_UNCERTAIN as may-have-executed', async () => {
		const { ctx } = executeContext(base, [
			{ statusCode: 409, body: { error: 'IDEMPOTENCY_UNCERTAIN' } },
		]);
		await expect(node.execute.call(ctx)).rejects.toThrow('may have been executed');
	});

	it('continues on fail with an error item', async () => {
		const { json } = await run(
			base,
			[{ statusCode: 403, body: { error: 'read-only key: trading is not permitted' } }],
			{
				continueOnFail: true,
			},
		);
		expect(json[0].error).toContain('HTTP 403');
	});
});

describe('order modify, close, delete (trading)', () => {
	it('modifies only the given fields', async () => {
		const { json, http } = await run(
			{
				resource: 'order',
				operation: 'modify',
				accountId: ACCOUNT,
				ticket: '123456789',
				modifyFields: { stoploss: 1.07, takeprofit: 0 },
			},
			[ok(ORDER)],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/OrderModify');
		expect(requestOf(http).qs).toEqual({
			id: ACCOUNT,
			ticket: '123456789',
			stoploss: '1.07',
			takeprofit: '0',
		});
		expect(json[0].done).toBe(true);
	});

	it('closes a position partly', async () => {
		const { http } = await run(
			{
				resource: 'order',
				operation: 'close',
				accountId: ACCOUNT,
				ticket: 123456789,
				closeOptions: { lots: 0.05 },
			},
			[ok(ORDER)],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/OrderClose');
		expect(requestOf(http).qs).toEqual({ id: ACCOUNT, ticket: '123456789', lots: '0.05' });
	});

	it('deletes a pending order', async () => {
		const { http } = await run(
			{ resource: 'order', operation: 'deletePending', accountId: ACCOUNT, ticket: '42' },
			[ok({ ...ORDER, ticket: 42 })],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/OrderDelete');
		expect(requestOf(http).qs).toEqual({ id: ACCOUNT, ticket: '42' });
	});

	it('rejects a non-numeric ticket before sending', async () => {
		const { ctx, http } = executeContext(
			{ resource: 'order', operation: 'close', accountId: ACCOUNT, ticket: 'abc' },
			[],
		);
		await expect(node.execute.call(ctx)).rejects.toThrow('ticket must be a non-negative integer');
		expect(http).not.toHaveBeenCalled();
	});
});

describe('market data', () => {
	it('gets a quote, bypassing the cache when asked', async () => {
		const { json, http } = await run(
			{
				resource: 'quote',
				operation: 'get',
				accountId: ACCOUNT,
				symbol: 'EURUSD',
				bypassCache: true,
			},
			[ok({ symbol: 'EURUSD', bid: 1.1, ask: 1.1002 })],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/GetQuote');
		expect(requestOf(http).qs).toEqual({ id: ACCOUNT, symbol: 'EURUSD', cached: '0' });
		expect(json[0].ask).toBe(1.1002);
	});

	it('lists symbols as items', async () => {
		const { json, http } = await run(
			{ resource: 'symbol', operation: 'getAll', accountId: ACCOUNT, returnAll: false, limit: 2 },
			[ok(['EURUSD', 'GBPUSD', 'XAUUSD'])],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/SymbolList');
		expect(json).toEqual([{ symbol: 'EURUSD' }, { symbol: 'GBPUSD' }]);
	});

	it('gets symbol params', async () => {
		const { json, http } = await run(
			{ resource: 'symbol', operation: 'getParams', accountId: ACCOUNT, symbol: 'XAUUSD' },
			[ok({ symbolInfo: { digits: 2 }, symbolGroup: { minVolume: 100 } })],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/SymbolParams');
		expect(requestOf(http).qs).toEqual({ id: ACCOUNT, symbol: 'XAUUSD' });
		expect(json[0]).toHaveProperty('symbolInfo');
	});

	it('gets candles', async () => {
		const bars = [
			{ time: '2026-10-01T00:00:00Z', openPrice: 1, highPrice: 2, lowPrice: 0.5, closePrice: 1.5 },
			{ time: '2026-10-01T01:00:00Z', openPrice: 1.5, highPrice: 2, lowPrice: 1, closePrice: 1.2 },
		];
		const { json, http } = await run(
			{
				resource: 'priceHistory',
				operation: 'getCandles',
				accountId: ACCOUNT,
				symbol: 'EURUSD',
				timeFrame: 'H1',
				from: '2026-10-01',
				to: 1791796502,
				returnAll: true,
			},
			[ok(bars)],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/PriceHistory');
		expect(requestOf(http).qs).toEqual({
			id: ACCOUNT,
			symbol: 'EURUSD',
			from: '2026-10-01T00:00:00Z',
			to: '1791796502',
			timeFrame: 'H1',
		});
		expect(json).toHaveLength(2);
	});

	it('gets calendar events without an account id', async () => {
		const { json, http } = await run(
			{
				resource: 'calendar',
				operation: 'getEvents',
				calendarFilters: { country: 'USD', impact: 'High' },
				returnAll: true,
			},
			[
				ok({
					count: 1,
					stale: false,
					updatedAt: null,
					events: [{ title: 'CPI', country: 'USD', impact: 'High' }],
				}),
			],
		);
		expect(requestOf(http).url).toBe('https://api.metatraderapi.net/news');
		expect(requestOf(http).qs).toEqual({ country: 'USD', impact: 'High' });
		expect(json).toEqual([{ title: 'CPI', country: 'USD', impact: 'High', calendarStale: false }]);
	});
});

describe('reads', () => {
	it('are not retried inside the node and report rate limits', async () => {
		const { ctx, http } = executeContext(
			{ resource: 'account', operation: 'getSummary', accountId: ACCOUNT },
			[
				{
					statusCode: 429,
					body: { error: 'RATE_LIMITED', retryAfterSeconds: 2 },
					headers: { 'retry-after': '2' },
				},
				ok({}),
			],
		);
		const err = (await node.execute.call(ctx).catch((e: Error) => e)) as Error & {
			description?: string;
		};
		expect(err.message).toContain('HTTP 429, RATE_LIMITED');
		expect(err.message).not.toContain('may have been executed');
		expect(err.description).toContain('Retry after 2 s.');
		expect(http).toHaveBeenCalledTimes(1);
	});

	it('use a 75 s timeout and never follow redirects', async () => {
		const { http } = await run(
			{ resource: 'account', operation: 'getSummary', accountId: ACCOUNT },
			[ok({})],
		);
		const req = http.mock.calls[0][1] as IDataObject;
		expect(req.timeout).toBe(75_000);
		expect(req.disableFollowRedirect).toBe(true);
		expect(req.ignoreHttpStatusErrors).toBe(true);
	});

	it('pair every output item with its input item', async () => {
		const { out } = await run(
			{ resource: 'account', operation: 'getSummary', accountId: ACCOUNT },
			[ok({ n: 1 }), ok({ n: 2 })],
			{ items: 2 },
		);
		expect(out.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
	});
});

describe('not-sent errors on trades', () => {
	it('say the order was not sent for RATE_LIMITED', async () => {
		const { ctx } = executeContext(
			{ resource: 'order', operation: 'close', accountId: ACCOUNT, ticket: '1' },
			[{ statusCode: 429, body: { error: 'RATE_LIMITED', retryAfterSeconds: 1 } }],
		);
		const err = (await node.execute.call(ctx).catch((e: Error) => e)) as Error & {
			description?: string;
		};
		expect(err.description).toContain('The order was not sent.');
		expect(err.message).not.toContain('may have been executed');
	});
});
