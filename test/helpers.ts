import { vi } from 'vitest';
import type { IDataObject, IExecuteFunctions, INode, IPollFunctions } from 'n8n-workflow';

export interface MockResponse {
	statusCode: number;
	body: unknown;
	headers?: Record<string, string>;
}

export const NODE: INode = {
	id: '6f1c2d3e-0000-4000-8000-000000000001',
	name: 'MetaTrader API',
	type: 'n8n-nodes-metatraderapi.metaTraderApi',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

export const ACCOUNT = '3f0c1a2b-1111-4222-8333-444455556666';

export function ok(body: unknown): MockResponse {
	return { statusCode: 200, body, headers: {} };
}

/** A mock IExecuteFunctions. `responses` are returned in order; an Error instance is thrown. */
export function executeContext(
	params: IDataObject,
	responses: Array<MockResponse | Error>,
	opts: { continueOnFail?: boolean; executionId?: string; runIndex?: number; items?: number } = {},
) {
	const queue = [...responses];
	const http = vi.fn(async () => {
		const next = queue.shift();
		if (!next) throw new Error('no mock response left');
		if (next instanceof Error) throw next;
		return next;
	});
	const ctx = {
		getInputData: () => Array.from({ length: opts.items ?? 1 }, () => ({ json: {} })),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getNode: () => NODE,
		continueOnFail: () => opts.continueOnFail ?? false,
		getExecutionId: () => opts.executionId ?? '101',
		evaluateExpression: () => opts.runIndex ?? 0,
		helpers: { httpRequestWithAuthentication: http },
	} as unknown as IExecuteFunctions;
	return { ctx, http };
}

export function pollContext(
	params: IDataObject,
	responses: Array<MockResponse | Error>,
	staticData: IDataObject,
	mode: 'manual' | 'trigger' = 'trigger',
) {
	const queue = [...responses];
	const http = vi.fn(async () => {
		const next = queue.shift();
		if (!next) throw new Error('no mock response left');
		if (next instanceof Error) throw next;
		return next;
	});
	const ctx = {
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getNode: () => ({ ...NODE, type: 'n8n-nodes-metatraderapi.metaTraderApiTrigger' }),
		getWorkflowStaticData: () => staticData,
		getMode: () => mode,
		helpers: {
			httpRequestWithAuthentication: http,
			returnJsonArray: (rows: IDataObject[]) => rows.map((json) => ({ json })),
		},
	} as unknown as IPollFunctions;
	return { ctx, http };
}

/** The request options of the n-th HTTP call. */
export function requestOf(http: ReturnType<typeof vi.fn>, n = 0) {
	const call = http.mock.calls[n] as unknown[];
	return call[1] as { url: string; qs: IDataObject; method: string; timeout: number };
}
