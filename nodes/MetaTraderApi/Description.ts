import type { INodeProperties } from 'n8n-workflow';

const TRADE_NOTICE =
	'Trading operation: this sends a real request to the broker. It is never retried automatically. Do not turn on "Retry On Fail" for it: if the call fails without a clear answer, the order may still have been executed, so check open positions first.';

export const TIMEFRAMES = [
	'M1',
	'M2',
	'M3',
	'M4',
	'M5',
	'M6',
	'M10',
	'M12',
	'M15',
	'M20',
	'M30',
	'H1',
	'H2',
	'H3',
	'H4',
	'H6',
	'H8',
	'H12',
	'D1',
	'W1',
	'MN1',
];

const OPERATION_TYPES = [
	{ name: 'Buy', value: 'Buy', description: 'Market buy at the current ask' },
	{ name: 'Sell', value: 'Sell', description: 'Market sell at the current bid' },
	{ name: 'Buy Limit', value: 'BuyLimit', description: 'Pending buy below the market' },
	{ name: 'Sell Limit', value: 'SellLimit', description: 'Pending sell above the market' },
	{ name: 'Buy Stop', value: 'BuyStop', description: 'Pending buy above the market' },
	{ name: 'Sell Stop', value: 'SellStop', description: 'Pending sell below the market' },
	{ name: 'Buy Stop Limit', value: 'BuyStopLimit', description: 'MT5 only' },
	{ name: 'Sell Stop Limit', value: 'SellStopLimit', description: 'MT5 only' },
];

function show(resource: string, operation?: string[]): INodeProperties['displayOptions'] {
	return operation
		? { show: { resource: [resource], operation } }
		: { show: { resource: [resource] } };
}

function returnAllAndLimit(resource: string, operation: string): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			displayOptions: show(resource, [operation]),
			default: false,
			description: 'Whether to return all results or only up to a given limit',
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			displayOptions: {
				show: { resource: [resource], operation: [operation], returnAll: [false] },
			},
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
		},
	];
}

export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Account', value: 'account' },
		{ name: 'Calendar', value: 'calendar' },
		{ name: 'Connection', value: 'connection' },
		{ name: 'Order', value: 'order' },
		{ name: 'Position', value: 'position' },
		{ name: 'Price History', value: 'priceHistory' },
		{ name: 'Quote', value: 'quote' },
		{ name: 'Symbol', value: 'symbol' },
	],
	default: 'account',
};

export const operationProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('account'),
		options: [
			{
				name: 'Get Summary',
				value: 'getSummary',
				description: 'Get balance, equity, margin, free margin, leverage and currency',
				action: 'Get account summary',
			},
			{
				name: 'Get Details',
				value: 'getDetails',
				description: 'Get login, name, server, company and margin mode',
				action: 'Get account details',
			},
		],
		default: 'getSummary',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('connection'),
		options: [
			{
				name: 'Get State',
				value: 'getState',
				description: 'Get the connection state of one account, or of all accounts',
				action: 'Get connection state',
			},
			{
				name: 'Check',
				value: 'check',
				description: 'Check whether the account is connected to its broker right now',
				action: 'Check broker connection',
			},
		],
		default: 'getState',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('position'),
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get open positions',
				action: 'Get many open positions',
			},
		],
		default: 'getAll',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('order'),
		options: [
			{
				name: 'Close (Trading)',
				value: 'close',
				description: 'Close an open position, fully or partly (trading)',
				action: 'Close a position',
			},
			{
				name: 'Delete Pending (Trading)',
				value: 'deletePending',
				description: 'Cancel a pending order (trading)',
				action: 'Delete a pending order',
			},
			{
				name: 'Get History',
				value: 'getHistory',
				description: 'Get closed trades in a date range',
				action: 'Get order history',
			},
			{
				name: 'Get Pending',
				value: 'getPending',
				description: 'Get pending orders that are not filled yet',
				action: 'Get pending orders',
			},
			{
				name: 'Modify (Trading)',
				value: 'modify',
				description: 'Change stop loss, take profit, price or expiration (trading)',
				action: 'Modify an order',
			},
			{
				name: 'Send (Trading)',
				value: 'send',
				description: 'Place a market or pending order (trading)',
				action: 'Send an order',
			},
		],
		default: 'getPending',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('quote'),
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get the current bid and ask of a symbol',
				action: 'Get a quote',
			},
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('symbol'),
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: "Get the account's symbol names",
				action: 'Get many symbols',
			},
			{
				name: 'Get Params',
				value: 'getParams',
				description: 'Get digits, contract size, volume limits and stops level of a symbol',
				action: 'Get symbol parameters',
			},
		],
		default: 'getAll',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('priceHistory'),
		options: [
			{
				name: 'Get Candles',
				value: 'getCandles',
				description: 'Get OHLC bars of a symbol for a date range',
				action: 'Get candles',
			},
		],
		default: 'getCandles',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('calendar'),
		options: [
			{
				name: 'Get Events',
				value: 'getEvents',
				description: "Get this week's economic calendar events",
				action: 'Get calendar events',
			},
		],
		default: 'getEvents',
	},
];

export const fieldProperties: INodeProperties[] = [
	// ---- account id -------------------------------------------------------------
	{
		displayName: 'Account ID',
		name: 'accountId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 3f0c1a2b-...',
		description:
			'The account ID (UUID) shown on the account card in the dashboard. Not the broker login number.',
		displayOptions: {
			show: { resource: ['account', 'order', 'position', 'priceHistory', 'quote', 'symbol'] },
		},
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
		displayOptions: show('connection', ['check']),
	},
	{
		displayName: 'Account ID',
		name: 'accountId',
		type: 'string',
		default: '',
		placeholder: 'Leave empty for all accounts',
		description: 'The account ID (UUID). Leave empty to get the state of all your accounts.',
		displayOptions: show('connection', ['getState']),
	},

	// ---- trading notice ---------------------------------------------------------
	{
		displayName: TRADE_NOTICE,
		name: 'tradeNotice',
		type: 'notice',
		default: '',
		displayOptions: show('order', ['send', 'modify', 'close', 'deletePending']),
	},

	// ---- list operations --------------------------------------------------------
	...returnAllAndLimit('position', 'getAll'),
	...returnAllAndLimit('order', 'getPending'),
	...returnAllAndLimit('order', 'getHistory'),
	...returnAllAndLimit('symbol', 'getAll'),
	...returnAllAndLimit('priceHistory', 'getCandles'),
	...returnAllAndLimit('calendar', 'getEvents'),

	// ---- symbol -----------------------------------------------------------------
	{
		displayName: 'Symbol',
		name: 'symbol',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. EURUSD',
		description:
			'The symbol exactly as this broker names it (brokers add suffixes such as EURUSD.m). Use Symbol > Get Many to list them.',
		displayOptions: {
			show: {
				resource: ['quote', 'symbol', 'priceHistory', 'order'],
				operation: ['get', 'getParams', 'getCandles', 'send'],
			},
		},
	},
	{
		displayName: 'Bypass Cache',
		name: 'bypassCache',
		type: 'boolean',
		default: false,
		description: 'Whether to skip the 250 ms quote cache and always read a fresh price',
		displayOptions: show('quote', ['get']),
	},

	// ---- price history ----------------------------------------------------------
	{
		displayName: 'Timeframe',
		name: 'timeFrame',
		type: 'options',
		required: true,
		default: 'H1',
		options: TIMEFRAMES.map((tf) => ({ name: tf, value: tf })),
		description: 'Bar size',
		displayOptions: show('priceHistory', ['getCandles']),
	},

	// ---- date ranges ------------------------------------------------------------
	{
		displayName: 'From',
		name: 'from',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'Start of the range, UTC unless the value includes an offset',
		displayOptions: {
			show: { resource: ['order', 'priceHistory'], operation: ['getHistory', 'getCandles'] },
		},
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'End of the range, UTC unless the value includes an offset',
		displayOptions: {
			show: { resource: ['order', 'priceHistory'], operation: ['getHistory', 'getCandles'] },
		},
	},

	// ---- calendar ---------------------------------------------------------------
	{
		displayName: 'Filters',
		name: 'calendarFilters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('calendar', ['getEvents']),
		options: [
			{
				displayName: 'Currency',
				name: 'country',
				type: 'string',
				default: '',
				placeholder: 'e.g. USD',
				description: 'Only events for this currency',
			},
			{
				displayName: 'Impact',
				name: 'impact',
				type: 'options',
				default: 'High',
				options: [
					{ name: 'High', value: 'High' },
					{ name: 'Medium', value: 'Medium' },
					{ name: 'Low', value: 'Low' },
					{ name: 'Holiday', value: 'Holiday' },
				],
				description: 'Only events with this impact',
			},
		],
	},

	// ---- order: send ------------------------------------------------------------
	{
		displayName: 'Order Type',
		name: 'orderType',
		type: 'options',
		required: true,
		default: 'Buy',
		options: OPERATION_TYPES,
		description: 'Market or pending order type. Stop-limit types are MT5 only.',
		displayOptions: show('order', ['send']),
	},
	{
		displayName: 'Volume (Lots)',
		name: 'volume',
		type: 'number',
		required: true,
		default: 0.01,
		typeOptions: { minValue: 0, numberPrecision: 2 },
		description: "Order size in lots, rounded to the symbol's volume step",
		displayOptions: show('order', ['send']),
	},
	{
		displayName: 'Price',
		name: 'price',
		type: 'number',
		required: true,
		default: 0,
		typeOptions: { numberPrecision: 5 },
		description: 'Price of the pending order',
		displayOptions: {
			show: {
				resource: ['order'],
				operation: ['send'],
				orderType: [
					'BuyLimit',
					'SellLimit',
					'BuyStop',
					'SellStop',
					'BuyStopLimit',
					'SellStopLimit',
				],
			},
		},
	},
	{
		displayName: 'Stop Limit Price',
		name: 'stopLimitPrice',
		type: 'number',
		required: true,
		default: 0,
		typeOptions: { numberPrecision: 5 },
		description: 'The limit price placed when the stop price is reached',
		displayOptions: {
			show: {
				resource: ['order'],
				operation: ['send'],
				orderType: ['BuyStopLimit', 'SellStopLimit'],
			},
		},
	},
	{
		displayName: 'Options',
		name: 'sendOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('order', ['send']),
		options: [
			{
				displayName: 'Client Order ID',
				name: 'clientOrderId',
				type: 'string',
				default: '',
				description:
					'Your unique ID for this order (1-64 characters of A-Z a-z 0-9 _ . : -). Sending the same ID again returns the first result instead of placing a second order. When empty, an ID is derived from the execution, node, run and item.',
			},
			{
				displayName: 'Comment',
				name: 'comment',
				type: 'string',
				default: '',
				description: 'Free text; the broker may shorten or replace it',
			},
			{
				displayName: 'Expiration',
				name: 'expiration',
				type: 'dateTime',
				default: '',
				description:
					"Pending orders only. Read in the broker server's time zone. Without it the order is good until cancelled.",
			},
			{
				displayName: 'Magic Number',
				name: 'expertId',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0 },
				description: 'Integer tag to recognise your own orders later (returned as expertId)',
			},
			{
				displayName: 'Slippage (Points)',
				name: 'slippage',
				type: 'number',
				default: 10,
				typeOptions: { minValue: 0 },
				description: 'Maximum price deviation in points',
			},
			{
				displayName: 'Stop Loss',
				name: 'stoploss',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
				description: 'Absolute price; 0 means none',
			},
			{
				displayName: 'Take Profit',
				name: 'takeprofit',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
				description: 'Absolute price; 0 means none',
			},
		],
	},

	// ---- order: ticket-based operations ---------------------------------------
	{
		displayName: 'Ticket',
		name: 'ticket',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 123456789',
		description: 'Ticket number of the position or order',
		displayOptions: show('order', ['modify', 'close', 'deletePending']),
	},
	{
		displayName: 'Fields to Change',
		name: 'modifyFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		description:
			'Values left out are kept, except the expiration of a pending order: send it again on every modify',
		displayOptions: show('order', ['modify']),
		options: [
			{
				displayName: 'Expiration',
				name: 'expiration',
				type: 'dateTime',
				default: '',
				description: "Pending orders only. Read in the broker server's time zone.",
			},
			{
				displayName: 'Price',
				name: 'price',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
				description: 'New price of a pending order',
			},
			{
				displayName: 'Stop Limit Price',
				name: 'stoplimit',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
				description: 'New limit price of a stop-limit order (MT5)',
			},
			{
				displayName: 'Stop Loss',
				name: 'stoploss',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
				description: 'Absolute price; 0 removes it',
			},
			{
				displayName: 'Take Profit',
				name: 'takeprofit',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
				description: 'Absolute price; 0 removes it',
			},
		],
	},
	{
		displayName: 'Options',
		name: 'closeOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('order', ['close']),
		options: [
			{
				displayName: 'Comment',
				name: 'comment',
				type: 'string',
				default: '',
			},
			{
				displayName: 'Lots',
				name: 'lots',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0, numberPrecision: 2 },
				description: 'Lots to close. Empty, 0 or more than open closes the whole position.',
			},
			{
				displayName: 'Price',
				name: 'price',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 5 },
			},
			{
				displayName: 'Slippage (Points)',
				name: 'slippage',
				type: 'number',
				default: 10,
				typeOptions: { minValue: 0 },
			},
		],
	},
	{
		displayName: 'Error on Broker Refusal',
		name: 'errorOnRefusal',
		type: 'boolean',
		default: true,
		description:
			'Whether to fail the item when the broker refuses the request (state is not 10009). When off, the answer is returned with done: false.',
		displayOptions: show('order', ['send', 'modify', 'close', 'deletePending']),
	},
];
