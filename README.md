# n8n-nodes-metatraderapi

This is an n8n community node package for [metatraderapi.net](https://www.metatraderapi.net), a hosted REST API for MetaTrader 4 and MetaTrader 5 trading accounts. Use it to read account data, positions, orders, quotes, symbols, price history and the economic calendar, and to place, modify and close orders from your n8n workflows.

metatraderapi.net is not a broker: every order goes to the account's own broker, which fills or refuses it. It is not affiliated with MetaQuotes Ltd.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Trigger](#trigger)
- [Trading safety](#trading-safety)
- [Usage examples](#usage-examples)
- [Compatibility](#compatibility)
- [Resources](#resources)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation. The package name is `n8n-nodes-metatraderapi`.

The package has no runtime dependencies.

## Credentials

You need an API key and the ID of a connected account from the metatraderapi.net dashboard.

1. Sign in at [app.metatraderapi.net](https://app.metatraderapi.net/) and connect your MT4/MT5 account (broker server, login, password).
2. On the account's card, click **Generate key**. The key (`mt5api_...`) is shown once; copy it.
3. In n8n, create a **MetaTrader API** credential and paste the key into **API Key**. It is sent as the `x-api-key` header.
4. Click **Test**: n8n reads the connection state of your accounts (`GET /ConnectState`). No account ID is needed and nothing is traded.

The **Account ID** (a UUID from the account card, not the broker login number) is set on each node, so one credential can work with several accounts. Keys created with the `readOnly` flag work for every read operation; trading operations answer HTTP 403 with them. A key with the `accountScoped` flag works only for its own account.

Never put a full-access key where others can read it.

## Operations

All calls go to `https://api.metatraderapi.net`. Times in answers are UTC.

| Resource | Operation | Endpoint | Notes |
|---|---|---|---|
| Account | Get Summary | `/AccountSummary` | balance, equity, margin, free margin, margin level, leverage, currency |
| Account | Get Details | `/AccountDetails` | login, name, server, company, margin mode |
| Connection | Get State | `/ConnectState` | one account, or every account when Account ID is empty (one item each) |
| Connection | Check | `/CheckConnect` | `{ connected: true/false }`: is the account connected to its broker right now |
| Position | Get Many | `/OpenedOrders` | open positions (Buy/Sell) only, one item each |
| Order | Get Pending | `/OpenedOrders` | pending orders only (limit, stop, stop-limit), one item each |
| Order | Get History | `/OrderHistory` | closed trades between From and To, one item each |
| Order | **Send (Trading)** | `/OrderSend` | market or pending order, with optional stop loss, take profit, slippage, magic number, comment, expiration, Client Order ID |
| Order | **Modify (Trading)** | `/OrderModify` | change stop loss, take profit, price, stop-limit price or expiration |
| Order | **Close (Trading)** | `/OrderClose` | close a position fully, or partly with Lots |
| Order | **Delete Pending (Trading)** | `/OrderDelete` | cancel a pending order |
| Quote | Get | `/GetQuote` | bid, ask, last, time; optional cache bypass |
| Symbol | Get Many | `/SymbolList` | the account's symbol names, one item each |
| Symbol | Get Params | `/SymbolParams` | digits, contract size, tick value, stops level, volume limits |
| Price History | Get Candles | `/PriceHistory` | OHLC bars for a symbol, timeframe (M1 to MN1) and date range |
| Calendar | Get Events | `/news` | this week's economic events, optional currency and impact filter; no account ID needed |

List operations have **Return All** and **Limit**. Dates accept ISO-8601 (read as UTC when no offset is given) or unix seconds.

Symbols must be written exactly as the broker names them (for example `EURUSD.m`): use **Symbol > Get Many** to list them.

## Trigger

**MetaTrader API Trigger** polls `/OrderHistory` and starts the workflow once for every newly closed trade (full or partial close, stop loss and take profit hits).

- The first poll after activation only records a starting point: earlier trades are not emitted.
- Each poll re-reads the 15 minutes before the previous poll and skips trades it has already emitted, so a trade the broker reports a little late is not lost and none is emitted twice.
- A manual test run returns the most recent closed trade of the last 7 days as sample data.

## Trading safety

The four trading operations are labelled **(Trading)** in the operation list and show a notice in the node.

- **A broker refusal is HTTP 200.** The answer's `state` is the broker's result code: `10009` means done, anything else means refused (for example `10019` not enough money, `10018` market closed). The node adds `done` (true/false) and `stateDescription` to every trading answer. With **Error on Broker Refusal** on (the default), a refusal fails the item; turn it off to receive the refusal as an item.
- **Trades are never retried by the node.** If a trading call fails without a clear answer (no answer at all, `TIMEOUT`, a connection that dropped while handling the request, HTTP 500 or 520-524), the error says **"the order may have been executed"**. Check **Position > Get Many** and **Order > Get Pending** before sending it again.
- **Do not turn on n8n's "Retry On Fail" for trading operations.** It is fine for read operations.
- **Client Order ID.** Send uses an idempotency ID so that a resend does not create a second order: sending the same ID again returns the first result. If you leave it empty, the node derives one from the execution, node, run and item, so a retry within the same execution replays the first result instead of opening a second position. Set your own (for example `{{ $json.signalId }}`) when the same signal may arrive in different executions. Modify, Close and Delete Pending are not de-duplicated by the API.
- Errors that prove the request was never sent (`CONNECTION_UNREACHABLE`, `RATE_LIMITED`, `ACCOUNT_RESUMING`, account not connected yet) say so in the error description.

## Usage examples

**Daily equity report.** Schedule Trigger (every day 22:00) -> MetaTrader API (Account > Get Summary) -> Slack/Email with `{{ $json.balance }}`, `{{ $json.equity }}` and `{{ $json.marginLevel }}`.

**Webhook signal to order.** Webhook (receives `{ "symbol": "EURUSD", "side": "Buy", "lots": 0.1, "id": "sig-7781" }`) -> MetaTrader API (Order > Send): Symbol `{{ $json.symbol }}`, Order Type `{{ $json.side }}`, Volume `{{ $json.lots }}`, Client Order ID `{{ $json.id }}`. Check `{{ $json.done }}` downstream.

**Closed-trade journal.** MetaTrader API Trigger (Trade Closed) -> Google Sheets (append row with ticket, symbol, lots, open and close price, profit).

**News filter.** Schedule Trigger -> MetaTrader API (Calendar > Get Events, Impact High, Currency USD) -> IF an event is within the next 30 minutes -> skip trading.

## Compatibility

- Built with `@n8n/node-cli` 1.x, n8n Nodes API version 1.
- Requires Node.js 22 or later for development.
- Works with MT4 and MT5 accounts. Stop-limit order types are MT5 only.

## Development

```bash
npm install
npm run lint
npm test
npm run build
npm run dev   # starts a local n8n with this package loaded
```

Releases are published to npm only by the GitHub Actions workflow `.github/workflows/publish.yml`, with an npm provenance statement, when a version tag (for example `0.1.0`) is pushed.

## Resources

- [API reference](https://app.metatraderapi.net/docs)
- [Errors and retry rules](https://www.metatraderapi.net/docs/errors.md)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE), copyright metatraderapi.net.
