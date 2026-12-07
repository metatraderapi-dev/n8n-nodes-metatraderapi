import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export const BASE_URL = 'https://api.metatraderapi.net';

/** A read can take about 65 s: the API retries a timed-out read once. */
export const REQUEST_TIMEOUT_MS = 75_000;

export const CREDENTIAL_NAME = 'metaTraderApi';

type Context = IExecuteFunctions | IPollFunctions;

export type QueryValue = string | number | boolean | undefined | null;

export interface RequestOptions {
	/** True for trading calls: never retried, and an unclear failure is reported as "may have been executed". */
	trade?: boolean;
	itemIndex?: number;
}

/**
 * Raw error codes of the API mapped to neutral names. The raw strings are kept only here so
 * that error messages shown in n8n always use the neutral wording.
 */
const NEUTRAL_CODES: Record<string, string> = {
	TERMINAL_UNREACHABLE: 'CONNECTION_UNREACHABLE',
	TERMINAL_NOT_CONNECTED: 'CONNECTION_NOT_READY',
	TERMINAL_ERROR: 'CONNECTION_FAULT',
	NOT_ON_THIS_TERMINAL: 'ENDPOINT_NOT_AVAILABLE',
};

const ERROR_HINTS: Record<string, string> = {
	CONNECTION_UNREACHABLE:
		"The account's connection could not be reached. The request was not sent; it is safe to try again.",
	CONNECTION_NOT_READY:
		"The account's connection was not ready or dropped while handling the request.",
	CONNECTION_FAULT: "The account's connection reported an unexpected fault.",
	ENDPOINT_NOT_AVAILABLE:
		"This account's connection does not support this operation yet. Contact support@metatraderapi.net.",
	TIMEOUT: 'No answer in time.',
	RATE_LIMITED: 'Rate limit reached. Wait the number of seconds in Retry-After and try again.',
	ACCOUNT_RESUMING: 'A suspended account is being resumed. Try again in about 20 seconds.',
	BAD_REQUEST: 'A parameter is invalid. The message names it.',
	TRADE_REQUEST_ERROR:
		'The request reached the account but was invalid there (unknown symbol or ticket, bad timeframe, invalid arguments). Do not retry it unchanged.',
	IDEMPOTENCY_UNCERTAIN:
		'An earlier attempt with this Client Order ID timed out after it was sent, so it may have been executed. Check open positions, then send again only with a new Client Order ID.',
	IDEMPOTENCY_KEY_REUSED:
		'This Client Order ID was already used for a different order. Use a new ID for every new order.',
	NO_SUBSCRIPTION: 'The subscription is not active. Restart it in the dashboard.',
};

/** Codes on a trade that mean the order may have reached the broker. */
const MAY_HAVE_EXECUTED_CODES = new Set(['TIMEOUT', 'CONNECTION_NOT_READY', 'CONNECTION_FAULT']);

/** Codes that prove the request never reached the broker. */
const NOT_SENT_CODES = new Set([
	'RATE_LIMITED',
	'CONNECTION_UNREACHABLE',
	'ACCOUNT_RESUMING',
	"this account's API connection isn't connected yet",
]);

const MAY_HAVE_EXECUTED_NOTE =
	'The order may have been executed. Check open positions and pending orders before sending it again. Do not turn on "Retry On Fail" for trading operations.';

/** Replaces the API's internal wording in free-text messages with the neutral one. */
export function neutralText(text: string): string {
	return text.replace(/terminals?/gi, (m) =>
		m.toLowerCase().endsWith('s') ? 'connections' : 'connection',
	);
}

function neutralBody(body: unknown): JsonObject {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return {
			error: typeof body === 'string' ? neutralText(body).slice(0, 500) : 'unexpected answer',
		};
	}
	const out: JsonObject = {};
	for (const [key, value] of Object.entries(body as IDataObject)) {
		if (typeof value === 'string') {
			out[key] = NEUTRAL_CODES[value] ?? neutralText(value);
		} else {
			out[key] = value as JsonObject[string];
		}
	}
	return out;
}

/** Whether a failed trade response leaves the outcome open (the order may have been executed). */
export function tradeMayHaveExecuted(status: number, code: string | undefined): boolean {
	if (status === 500 || (status >= 520 && status <= 524)) return true;
	if (status === 409 && code === 'IDEMPOTENCY_UNCERTAIN') return true;
	return code !== undefined && MAY_HAVE_EXECUTED_CODES.has(code);
}

function cleanQuery(qs: Record<string, QueryValue>): IDataObject {
	const out: IDataObject = {};
	for (const [key, value] of Object.entries(qs)) {
		if (value === undefined || value === null || value === '') continue;
		out[key] = typeof value === 'number' ? formatNumber(value) : value;
	}
	return out;
}

/**
 * Calls one classic endpoint (GET, x-api-key, query parameters) and returns the parsed JSON.
 * Nothing is retried here: reads can use n8n's "Retry On Fail"; trades must not.
 */
export async function apiRequest(
	this: Context,
	path: string,
	qs: Record<string, QueryValue> = {},
	options: RequestOptions = {},
): Promise<unknown> {
	const { trade = false, itemIndex } = options;
	const request: IHttpRequestOptions = {
		method: 'GET',
		url: `${BASE_URL}${path}`,
		qs: cleanQuery(qs),
		headers: { accept: 'application/json' },
		json: true,
		timeout: REQUEST_TIMEOUT_MS,
		// A redirect is never followed: the key must not reach another host, and a trade must not be re-sent.
		disableFollowRedirect: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};

	let response: IN8nHttpFullResponse;
	try {
		response = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_NAME,
			request,
		)) as IN8nHttpFullResponse;
	} catch (error) {
		// No HTTP answer at all (network error or timeout).
		const reason = neutralText((error as Error)?.message ?? 'network error');
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: trade
				? `No answer from the API for ${path}: the order may have been executed`
				: `No answer from the API for ${path}`,
			description: trade ? `${reason}. ${MAY_HAVE_EXECUTED_NOTE}` : reason,
			itemIndex,
		});
	}

	const status = Number(response.statusCode);
	if (status >= 200 && status < 300) return response.body;

	const body = neutralBody(response.body);
	const code = typeof body.error === 'string' ? body.error : undefined;
	const apiMessage = typeof body.message === 'string' ? body.message : undefined;
	const hint = code ? ERROR_HINTS[code] : undefined;
	const mayHaveExecuted = trade && tradeMayHaveExecuted(status, code);
	const retryAfter = response.headers?.['retry-after'] ?? body.retryAfterSeconds;

	const descriptionParts = [apiMessage, hint];
	if (retryAfter !== undefined && retryAfter !== null)
		descriptionParts.push(`Retry after ${String(retryAfter)} s.`);
	if (mayHaveExecuted) descriptionParts.push(MAY_HAVE_EXECUTED_NOTE);
	else if (
		trade &&
		(status === 429 || status === 503) &&
		code !== undefined &&
		NOT_SENT_CODES.has(code)
	) {
		descriptionParts.push('The order was not sent.');
	}

	let message = `${path} failed (HTTP ${status}${code ? `, ${code}` : ''})`;
	if (mayHaveExecuted) message += ': the order may have been executed';

	throw new NodeApiError(this.getNode(), body, {
		message,
		description: descriptionParts.filter(Boolean).join(' '),
		httpCode: String(status),
		itemIndex,
	});
}

// ---- value helpers -------------------------------------------------------------

/**
 * Formats a number as a plain decimal (never scientific notation), at most 10 decimals,
 * trailing zeros trimmed.
 */
export function formatNumber(n: number): string {
	if (!Number.isFinite(n)) throw new Error(`invalid number ${String(n)}`);
	if (Object.is(n, -0) || n === 0) return '0';
	const shortest = String(n);
	if (!/e/i.test(shortest)) {
		const decimals = (shortest.split('.')[1] ?? '').length;
		if (decimals <= 10) return shortest;
	}
	const fixed = Math.abs(n) >= 1e21 ? BigInt(Math.round(n)).toString() : n.toFixed(10);
	const out = fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
	return out === '-0' ? '0' : out;
}

/**
 * Normalises a date parameter for the API: unix seconds stay as they are; an ISO date/time is
 * sent as ISO-8601 UTC. A date/time without an offset is read as UTC.
 */
export function toApiDate(value: unknown): string {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return String(Math.floor(value > 1e11 ? value / 1000 : value));
	}
	const text = String(value ?? '').trim();
	if (text === '') throw new Error('date is empty');
	if (/^\d+$/.test(text)) return text;
	const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(text);
	const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
	const normalised = isDateOnly ? `${text}T00:00:00Z` : hasZone ? text : `${text}Z`;
	const date = new Date(normalised);
	if (Number.isNaN(date.getTime())) throw new Error(`"${text}" is not a valid date`);
	return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Tickets are digits only; kept as a string so large tickets keep their precision. */
export function toTicket(value: unknown): string {
	const text = String(value ?? '').trim();
	if (!/^\d+$/.test(text)) throw new Error(`ticket must be a non-negative integer, got "${text}"`);
	return text;
}

export const CLIENT_ORDER_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

/** FNV-1a, 32 bit, as 8 hex characters. */
function fnv1a(text: string, seed = 0x811c9dc5): string {
	let hash = seed >>> 0;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16).padStart(8, '0');
}

/**
 * A Client Order ID that is the same for the same execution, node, run and item. A retry of the
 * node inside the same execution therefore replays the first result instead of placing a second
 * order, while every new execution, loop run and item gets a new ID.
 */
export function deriveClientOrderId(
	executionId: string,
	nodeId: string,
	runIndex: number,
	itemIndex: number,
): string {
	const key = `${executionId}|${nodeId}|${runIndex}`;
	return `n8n-${fnv1a(key)}${fnv1a(key, 0x01000193)}-${runIndex}-${itemIndex}`;
}

// ---- order helpers -------------------------------------------------------------

/** Order types 0/1 (Buy/Sell) are positions; 2-7 are pending orders. */
export function isPosition(order: IDataObject): boolean {
	const type = order.orderType ?? order.type;
	if (typeof type === 'number') return type === 0 || type === 1;
	const normalised = String(type ?? '')
		.replace(/[\s_-]/g, '')
		.toLowerCase()
		.replace(/^op/, '');
	return normalised === 'buy' || normalised === 'sell' || normalised === '0' || normalised === '1';
}

export const STATE_DONE = 10009;

const STATE_MEANINGS: Record<number, string> = {
	10004: 'Requote',
	10006: 'Request rejected',
	10007: 'Request canceled by trader',
	10008: 'Order placed',
	10009: 'Request completed',
	10010: 'Only part of the request was completed',
	10011: 'Request processing error',
	10012: 'Request canceled by timeout',
	10013: 'Invalid request',
	10014: 'Invalid volume',
	10015: 'Invalid price',
	10016: 'Invalid stops',
	10017: 'Trading is disabled',
	10018: 'Market is closed',
	10019: 'Not enough money',
	10020: 'Prices changed',
	10021: 'No quotes to process the request',
	10022: 'Invalid order expiration',
	10023: 'Order state changed',
	10024: 'Too frequent requests',
	10025: 'No changes in request',
	10026: 'Autotrading disabled by server',
	10027: 'Algo trading disabled',
	10028: 'Request locked for processing',
	10029: 'Order or position frozen',
	10030: 'Invalid order filling type',
	10031: 'No connection with the trade server',
	10033: 'Pending order limit reached',
	10034: 'Volume limit for the symbol reached',
};

export function stateMeaning(state: number | undefined): string {
	if (state === undefined) return 'No result code in the answer';
	return STATE_MEANINGS[state] ?? `Broker result code ${state}`;
}

/** Adds `done` and `stateDescription` to a trade answer; fails on a refusal when asked to. */
export function checkTradeResult(
	this: IExecuteFunctions,
	order: unknown,
	errorOnRefusal: boolean,
	itemIndex: number,
): IDataObject {
	if (!order || typeof order !== 'object' || Array.isArray(order)) {
		throw new NodeOperationError(
			this.getNode(),
			'Unexpected answer from the API: expected an order object',
			{
				itemIndex,
				description:
					'The order may have been executed. Check open positions before sending it again.',
			},
		);
	}
	const result = { ...(order as IDataObject) };
	const state = typeof result.state === 'number' ? result.state : Number(result.state ?? NaN);
	const known = Number.isFinite(state) ? state : undefined;
	result.done = known === STATE_DONE;
	result.stateDescription = stateMeaning(known);
	if (errorOnRefusal && !result.done) {
		throw new NodeOperationError(
			this.getNode(),
			`The broker refused the request: state ${known ?? 'missing'} (${String(result.stateDescription)})`,
			{
				itemIndex,
				description:
					'A broker refusal is a final answer: nothing was executed. Turn off "Error on Broker Refusal" to get the answer as an item instead.',
			},
		);
	}
	return result;
}

/** Returns the array inside an answer, or throws when the answer has another shape. */
export function expectArray(
	this: Context,
	data: unknown,
	what: string,
	itemIndex?: number,
): IDataObject[] {
	if (Array.isArray(data)) return data as IDataObject[];
	throw new NodeOperationError(this.getNode(), `Unexpected answer from the API: expected ${what}`, {
		itemIndex,
	});
}

export function expectObject(
	this: Context,
	data: unknown,
	what: string,
	itemIndex?: number,
): IDataObject {
	if (data && typeof data === 'object' && !Array.isArray(data)) return data as IDataObject;
	throw new NodeOperationError(this.getNode(), `Unexpected answer from the API: expected ${what}`, {
		itemIndex,
	});
}
