import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class MetaTraderApi implements ICredentialType {
	name = 'metaTraderApi';

	displayName = 'MetaTrader API';

	icon: Icon = {
		light: 'file:../icons/metatraderapi.svg',
		dark: 'file:../icons/metatraderapi.dark.svg',
	};

	documentationUrl = 'https://app.metatraderapi.net/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'mt5api_...',
			description:
				'API key from the metatraderapi.net dashboard (account card, "Generate key"). Sent as the x-api-key header.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-api-key': '={{$credentials.apiKey}}',
			},
		},
	};

	// Lists the connection state of your accounts: needs a valid key, no account ID, places no order.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.metatraderapi.net',
			url: '/ConnectState',
			method: 'GET',
		},
	};
}
