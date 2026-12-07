import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IDataObject } from 'n8n-workflow';

import {
	MetaTraderApiTrigger,
	OVERLAP_MS,
} from '../nodes/MetaTraderApiTrigger/MetaTraderApiTrigger.node';
import { MetaTraderApi as MetaTraderApiCredential } from '../credentials/MetaTraderApi.credentials';
import { ACCOUNT, ok, pollContext, requestOf } from './helpers';

const trigger = new MetaTraderApiTrigger();
const T0 = Date.parse('2026-12-07T12:00:00Z');

function trade(ticket: number, closeIso: string): IDataObject {
	return {
		ticket,
		symbol: 'EURUSD',
		closeTime: closeIso,
		closeTimestampUTC: Date.parse(closeIso) / 1000,
		profit: 1,
	};
}

afterEach(() => {
	vi.useRealTimers();
});

describe('trigger: trade closed', () => {
	it('stores a starting point on the first poll and emits nothing', async () => {
		vi.useFakeTimers({ now: T0 });
		const state: IDataObject = {};
		const { ctx, http } = pollContext({ accountId: ACCOUNT }, [], state);
		expect(await trigger.poll.call(ctx)).toBeNull();
		expect(http).not.toHaveBeenCalled();
		expect(state.lastPoll).toBe(T0);
	});

	it('emits only trades not seen before, oldest first, with an overlapping window', async () => {
		vi.useFakeTimers({ now: T0 + 60_000 });
		const state: IDataObject = { lastPoll: T0, accountId: ACCOUNT, seen: [] };
		const old = trade(1, '2026-12-07T11:55:00Z');
		const { ctx, http } = pollContext({ accountId: ACCOUNT }, [ok({ orders: [old] })], state);
		state.seen = [`1::${old.closeTimestampUTC}`];

		const second = trade(2, '2026-12-07T12:00:30Z');
		const third = trade(3, '2026-12-07T12:00:10Z');
		const { ctx: ctx2 } = pollContext(
			{ accountId: ACCOUNT },
			[ok({ orders: [old, second, third] })],
			state,
		);

		// first poll: only the already-seen trade
		expect(await trigger.poll.call(ctx)).toBeNull();
		const req = requestOf(http);
		expect(req.url).toBe('https://api.metatraderapi.net/OrderHistory');
		expect(req.qs).toEqual({
			id: ACCOUNT,
			from: new Date(T0 - OVERLAP_MS).toISOString().replace(/\.\d{3}Z$/, 'Z'),
			to: new Date(T0 + 120_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
		});

		// second poll: two new trades, sorted by close time
		const out = await trigger.poll.call(ctx2);
		expect(out?.[0].map((i) => i.json.ticket)).toEqual([3, 2]);
		expect((state.seen as string[]).length).toBe(3);
	});

	it('starts fresh when the account id changes', async () => {
		vi.useFakeTimers({ now: T0 });
		const state: IDataObject = { lastPoll: T0 - 1000, accountId: 'other', seen: ['x'] };
		const { ctx, http } = pollContext({ accountId: ACCOUNT }, [], state);
		expect(await trigger.poll.call(ctx)).toBeNull();
		expect(http).not.toHaveBeenCalled();
		expect(state).toMatchObject({ accountId: ACCOUNT, seen: [] });
	});

	it('returns the latest closed trade as sample data in manual mode, without changing the state', async () => {
		vi.useFakeTimers({ now: T0 });
		const state: IDataObject = {};
		const { ctx } = pollContext(
			{ accountId: ACCOUNT },
			[ok({ orders: [trade(1, '2026-12-01T10:00:00Z'), trade(2, '2026-12-05T10:00:00Z')] })],
			state,
			'manual',
		);
		const out = await trigger.poll.call(ctx);
		expect(out?.[0].map((i) => i.json.ticket)).toEqual([2]);
		expect(state).toEqual({});
	});
});

describe('credential', () => {
	const cred = new MetaTraderApiCredential();

	it('sends the key as x-api-key', () => {
		expect(cred.authenticate).toEqual({
			type: 'generic',
			properties: { headers: { 'x-api-key': '={{$credentials.apiKey}}' } },
		});
		expect(cred.properties[0].typeOptions?.password).toBe(true);
	});

	it('tests against a cheap read endpoint that needs no account id', () => {
		expect(cred.test.request).toMatchObject({
			baseURL: 'https://api.metatraderapi.net',
			url: '/ConnectState',
			method: 'GET',
		});
	});
});
