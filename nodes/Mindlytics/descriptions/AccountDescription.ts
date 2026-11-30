import { INodeProperties } from 'n8n-workflow';

export const AccountOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Me',
				value: 'getMe',
				description:
					'Get the organization, plan, API key scopes, calls left today and connected WhatsApp number',
				action: 'Get account info',
			},
			{
				name: 'Get Team',
				value: 'getTeam',
				description: 'List active teammates',
				action: 'Get teammates',
			},
		],
		default: 'getMe',
	},
];
