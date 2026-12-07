import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { fieldProperties, operationProperties, resourceProperty } from './Description';
import {
	apiRequest,
	checkTradeResult,
	CLIENT_ORDER_ID_RE,
	deriveClientOrderId,
	expectArray,
	expectObject,
	isPosition,
	toApiDate,
	toTicket,
	type QueryValue,
} from './GenericFunctions';

export class MetaTraderApi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MetaTrader API',
		name: 'metaTraderApi',
		icon: {
			light: 'file:../../icons/metatraderapi.svg',
			dark: 'file:../../icons/metatraderapi.dark.svg',
		},
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Read and trade MT4/MT5 accounts through metatraderapi.net',
		defaults: {
			name: 'MetaTrader API',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [
			{
				name: 'metaTraderApi',
				required: true,
			},
		],
		properties: [resourceProperty, ...operationProperties, ...fieldProperties],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const results = await runOperation.call(this, resource, operation, i);
				for (const json of results) {
					returnData.push({ json, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeApiError) {
					// Returns the same error: keeps its HTTP status, message and description.
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

function accountId(this: IExecuteFunctions, i: number, required = true): string | undefined {
	const id = String(this.getNodeParameter('accountId', i, '') ?? '').trim();
	if (!id && required) {
		throw new NodeOperationError(this.getNode(), 'Account ID is required', { itemIndex: i });
	}
	return id || undefined;
}

function limitResults(this: IExecuteFunctions, rows: IDataObject[], i: number): IDataObject[] {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	if (returnAll) return rows;
	const limit = this.getNodeParameter('limit', i, 50) as number;
	return rows.slice(0, limit);
}

function dateParam(this: IExecuteFunctions, name: string, i: number): string {
	const value = this.getNodeParameter(name, i, '');
	try {
		return toApiDate(value);
	} catch (error) {
		throw new NodeOperationError(this.getNode(), `${name}: ${(error as Error).message}`, {
			itemIndex: i,
		});
	}
}

function nonEmpty(value: unknown): boolean {
	return value !== undefined && value !== null && value !== '';
}

function runIndexOf(this: IExecuteFunctions, i: number): number {
	try {
		const value = Number(this.evaluateExpression('{{ $runIndex }}', i));
		return Number.isInteger(value) && value >= 0 ? value : 0;
	} catch (error) {
		// $runIndex is always defined at run time; 0 is the value of the first run.
		void error;
		return 0;
	}
}

async function runOperation(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): Promise<IDataObject[]> {
	const read = (path: string, qs: Record<string, QueryValue> = {}) =>
		apiRequest.call(this, path, qs, { itemIndex: i });
	const trade = (path: string, qs: Record<string, QueryValue>) =>
		apiRequest.call(this, path, qs, { trade: true, itemIndex: i });

	// ---- account --------------------------------------------------------------
	if (resource === 'account') {
		const id = accountId.call(this, i);
		if (operation === 'getSummary') {
			return [expectObject.call(this, await read('/AccountSummary', { id }), 'an object', i)];
		}
		if (operation === 'getDetails') {
			return [expectObject.call(this, await read('/AccountDetails', { id }), 'an object', i)];
		}
	}

	// ---- connection -------------------------------------------------------------
	if (resource === 'connection') {
		if (operation === 'getState') {
			const id = accountId.call(this, i, false);
			const data = expectObject.call(this, await read('/ConnectState', { id }), 'an object', i);
			if (!id && Array.isArray(data.connections)) return data.connections as IDataObject[];
			return [data];
		}
		if (operation === 'check') {
			const id = accountId.call(this, i);
			const data = await read('/CheckConnect', { id });
			if (typeof data !== 'boolean') {
				throw new NodeOperationError(
					this.getNode(),
					'Unexpected answer from the API: expected true or false',
					{
						itemIndex: i,
					},
				);
			}
			return [{ accountId: id, connected: data }];
		}
	}

	// ---- positions --------------------------------------------------------------
	if (resource === 'position' && operation === 'getAll') {
		const id = accountId.call(this, i);
		const rows = expectArray.call(
			this,
			await read('/OpenedOrders', { id }),
			'an array of orders',
			i,
		);
		return limitResults.call(this, rows.filter(isPosition), i);
	}

	// ---- orders -----------------------------------------------------------------
	if (resource === 'order') {
		const id = accountId.call(this, i);

		if (operation === 'getPending') {
			const rows = expectArray.call(
				this,
				await read('/OpenedOrders', { id }),
				'an array of orders',
				i,
			);
			return limitResults.call(
				this,
				rows.filter((row) => !isPosition(row)),
				i,
			);
		}

		if (operation === 'getHistory') {
			const from = dateParam.call(this, 'from', i);
			const to = dateParam.call(this, 'to', i);
			const data = expectObject.call(
				this,
				await read('/OrderHistory', { id, from, to }),
				'an object',
				i,
			);
			const rows = expectArray.call(this, data.orders, 'an object with an orders array', i);
			return limitResults.call(this, rows, i);
		}

		const errorOnRefusal = this.getNodeParameter('errorOnRefusal', i, true) as boolean;

		if (operation === 'send') {
			const symbol = String(this.getNodeParameter('symbol', i)).trim();
			const orderType = this.getNodeParameter('orderType', i) as string;
			const volume = this.getNodeParameter('volume', i) as number;
			const options = this.getNodeParameter('sendOptions', i, {}) as IDataObject;
			if (!symbol)
				throw new NodeOperationError(this.getNode(), 'Symbol is required', { itemIndex: i });
			if (typeof volume !== 'number' || !(volume > 0)) {
				throw new NodeOperationError(this.getNode(), 'Volume must be greater than 0 lots', {
					itemIndex: i,
				});
			}
			const isPending = orderType !== 'Buy' && orderType !== 'Sell';
			const isStopLimit = orderType === 'BuyStopLimit' || orderType === 'SellStopLimit';

			let clientOrderId = String(options.clientOrderId ?? '').trim();
			if (!clientOrderId) {
				clientOrderId = deriveClientOrderId(
					this.getExecutionId() ?? 'manual',
					this.getNode().id,
					runIndexOf.call(this, i),
					i,
				);
			}
			if (!CLIENT_ORDER_ID_RE.test(clientOrderId)) {
				throw new NodeOperationError(
					this.getNode(),
					'Client Order ID must be 1-64 characters of A-Z a-z 0-9 _ . : -',
					{ itemIndex: i },
				);
			}

			const qs: Record<string, QueryValue> = {
				id,
				symbol,
				operation: orderType,
				volume,
				price: isPending ? (this.getNodeParameter('price', i) as number) : undefined,
				stopLimitPrice: isStopLimit
					? (this.getNodeParameter('stopLimitPrice', i) as number)
					: undefined,
				stoploss: options.stoploss as number | undefined,
				takeprofit: options.takeprofit as number | undefined,
				slippage: options.slippage as number | undefined,
				expertId: options.expertId as number | undefined,
				comment: options.comment as string | undefined,
				expiration: nonEmpty(options.expiration) ? toApiDate(options.expiration) : undefined,
				clientOrderId,
			};
			const order = await trade('/OrderSend', qs);
			const result = checkTradeResult.call(this, order, errorOnRefusal, i);
			if (result.clientOrderId === undefined) result.clientOrderId = clientOrderId;
			return [result];
		}

		if (operation === 'modify') {
			const ticket = toTicket(this.getNodeParameter('ticket', i));
			const fields = this.getNodeParameter('modifyFields', i, {}) as IDataObject;
			const qs: Record<string, QueryValue> = {
				id,
				ticket,
				stoploss: fields.stoploss as number | undefined,
				takeprofit: fields.takeprofit as number | undefined,
				price: fields.price as number | undefined,
				stoplimit: fields.stoplimit as number | undefined,
				expiration: nonEmpty(fields.expiration) ? toApiDate(fields.expiration) : undefined,
			};
			return [checkTradeResult.call(this, await trade('/OrderModify', qs), errorOnRefusal, i)];
		}

		if (operation === 'close') {
			const ticket = toTicket(this.getNodeParameter('ticket', i));
			const options = this.getNodeParameter('closeOptions', i, {}) as IDataObject;
			const qs: Record<string, QueryValue> = {
				id,
				ticket,
				lots: options.lots as number | undefined,
				price: options.price as number | undefined,
				slippage: options.slippage as number | undefined,
				comment: options.comment as string | undefined,
			};
			return [checkTradeResult.call(this, await trade('/OrderClose', qs), errorOnRefusal, i)];
		}

		if (operation === 'deletePending') {
			const ticket = toTicket(this.getNodeParameter('ticket', i));
			return [
				checkTradeResult.call(this, await trade('/OrderDelete', { id, ticket }), errorOnRefusal, i),
			];
		}
	}

	// ---- quotes -----------------------------------------------------------------
	if (resource === 'quote' && operation === 'get') {
		const id = accountId.call(this, i);
		const symbol = String(this.getNodeParameter('symbol', i)).trim();
		const bypassCache = this.getNodeParameter('bypassCache', i, false) as boolean;
		const data = await read('/GetQuote', { id, symbol, cached: bypassCache ? 0 : undefined });
		return [expectObject.call(this, data, 'a quote object', i)];
	}

	// ---- symbols ----------------------------------------------------------------
	if (resource === 'symbol') {
		const id = accountId.call(this, i);
		if (operation === 'getAll') {
			const names = expectArray.call(
				this,
				await read('/SymbolList', { id }),
				'an array of symbol names',
				i,
			);
			return limitResults.call(
				this,
				names.map((name) => ({ symbol: name as unknown as string })),
				i,
			);
		}
		if (operation === 'getParams') {
			const symbol = String(this.getNodeParameter('symbol', i)).trim();
			return [expectObject.call(this, await read('/SymbolParams', { id, symbol }), 'an object', i)];
		}
	}

	// ---- price history ----------------------------------------------------------
	if (resource === 'priceHistory' && operation === 'getCandles') {
		const id = accountId.call(this, i);
		const symbol = String(this.getNodeParameter('symbol', i)).trim();
		const timeFrame = this.getNodeParameter('timeFrame', i) as string;
		const from = dateParam.call(this, 'from', i);
		const to = dateParam.call(this, 'to', i);
		const bars = expectArray.call(
			this,
			await read('/PriceHistory', { id, symbol, from, to, timeFrame }),
			'an array of bars',
			i,
		);
		return limitResults.call(this, bars, i);
	}

	// ---- calendar ---------------------------------------------------------------
	if (resource === 'calendar' && operation === 'getEvents') {
		const filters = this.getNodeParameter('calendarFilters', i, {}) as IDataObject;
		const data = expectObject.call(
			this,
			await read('/news', { country: filters.country as string, impact: filters.impact as string }),
			'an object with an events array',
			i,
		);
		const events = expectArray.call(this, data.events, 'an object with an events array', i);
		return limitResults
			.call(this, events, i)
			.map((event) => ({ ...event, calendarStale: data.stale === true }));
	}

	throw new NodeOperationError(
		this.getNode(),
		`Unsupported operation "${operation}" for resource "${resource}"`,
		{
			itemIndex: i,
		},
	);
}
