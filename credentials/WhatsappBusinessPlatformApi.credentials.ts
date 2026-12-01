import {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class WhatsappBusinessPlatformApi implements ICredentialType {
	name = 'whatsappBusinessPlatformApi';
	displayName = 'Mindlytics API';
	icon: Icon = { light: 'file:../nodes/Mindlytics/mindlytics.svg', dark: 'file:../nodes/Mindlytics/mindlytics.dark.svg' };
	documentationUrl = 'https://docs.mindlytics.in/';
	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			placeholder: 'wbp_api_...',
			required: true,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://wbp-api.mindlytics.in',
			// Works with any valid key, whatever its scopes.
			url: '/api/v1/me',
		},
	};
}
