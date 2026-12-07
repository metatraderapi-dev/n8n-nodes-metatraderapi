import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { apiRequest, expectArray, expectObject } from '../MetaTraderApi/GenericFunctions';

/** Each poll re-reads this much history before the last poll, to catch trades the broker reports late. */
export const OVERLAP_MS = 15 * 60 * 1000;

/** How far back a manual test run looks for a sample trade. */
const MANUAL_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

const MAX_SEEN = 5000;

interface PollState {
	lastPoll?: number;
	accountId?: string;
	seen?: string[];
}

function isoSeconds(ms: number): string {
	return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function tradeKey(row: IDataObject): string {
	const close = row.closeTimestampUTC ?? row.closeTime ?? '';
	return `${String(row.ticket ?? '')}:${String(row.positionTicket ?? '')}:${String(close)}`;
}

function closeTimeMs(row: IDataObject): number {
	if (typeof row.closeTimestampUTC === 'number') return row.closeTimestampUTC * 1000;
	const parsed = Date.parse(String(row.closeTime ?? ''));
	return Number.isNaN(parsed) ? 0 : parsed;
}

export class MetaTraderApiTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MetaTrader API Trigger',
		name: 'metaTraderApiTrigger',
		icon: {
			light: 'file:../../icons/metatraderapi.svg',
			dark: 'file:../../icons/metatraderapi.dark.svg',
		},
		group: ['trigger'],
		version: [1],
		subtitle: '={{"Closed trade: " + $parameter["accountId"]}}',
		description: 'Starts the workflow when a trade on an MT4/MT5 account is closed',
		defaults: {
			name: 'MetaTrader API Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'metaTraderApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Trade Closed',
						value: 'tradeClosed',
						description:
							'A position was closed (fully or partly), including stop loss and take profit hits',
					},
				],
				default: 'tradeClosed',
			},
			{
				displayName: 'Account ID',
				name: 'accountId',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. 3f0c1a2b-...',
				description:
					'The account ID (UUID) shown on the account card in the dashboard. Not the broker login number.',
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const accountId = String(this.getNodeParameter('accountId', '') ?? '').trim();
		if (!accountId) throw new NodeOperationError(this.getNode(), 'Account ID is required');

		const state = this.getWorkflowStaticData('node') as PollState;
		const now = Date.now();
		const manual = this.getMode() === 'manual';

		// A changed account starts fresh, so the trades of the new account are not all emitted at once.
		if (!manual && (state.lastPoll === undefined || state.accountId !== accountId)) {
			state.lastPoll = now;
			state.accountId = accountId;
			state.seen = [];
			return null;
		}

		const from = manual ? now - MANUAL_LOOKBACK_MS : (state.lastPoll as number) - OVERLAP_MS;
		const data = expectObject.call(
			this,
			await apiRequest.call(this, '/OrderHistory', {
				id: accountId,
				from: isoSeconds(from),
				to: isoSeconds(now + 60_000),
			}),
			'an object with an orders array',
		);
		const rows = expectArray.call(this, data.orders, 'an object with an orders array');

		if (manual) {
			// Show the most recent closed trade as sample data; the polling state is left unchanged.
			const latest = [...rows].sort((a, b) => closeTimeMs(b) - closeTimeMs(a)).slice(0, 1);
			return latest.length ? [this.helpers.returnJsonArray(latest)] : null;
		}

		const seen = new Set(state.seen ?? []);
		const fresh = rows.filter((row) => !seen.has(tradeKey(row)));

		// Everything the next window can return again was in this answer.
		state.seen = rows.map(tradeKey).slice(-MAX_SEEN);
		state.lastPoll = now;

		if (fresh.length === 0) return null;
		fresh.sort((a, b) => closeTimeMs(a) - closeTimeMs(b));
		return [this.helpers.returnJsonArray(fresh)];
	}
}
