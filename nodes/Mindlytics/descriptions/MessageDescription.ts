import { INodeProperties } from 'n8n-workflow';

export const MessageOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['message'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get delivery status of a message',
				action: 'Get a message',
			},
			{
				name: 'Retry',
				value: 'retry',
				description: 'Queue a FAILED message again (not campaign messages)',
				action: 'Retry a failed message',
			},
			{
				name: 'Send Template',
				value: 'sendTemplate',
				description: 'Send a WhatsApp template message to a contact',
				action: 'Send a template message',
			},
		],
		default: 'sendTemplate',
	},
];

export const MessageFields: INodeProperties[] = [
	// ─── GET ─────────────────────────────────────────────────────────────────
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['message'], operation: ['get', 'retry'] } },
	},

	// ─── SEND TEMPLATE ───────────────────────────────────────────────────────
	{
		displayName: 'Contact',
		name: 'contactId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		description: 'Contact to send the message to. Use "By Phone Number" to send without a pre-existing contact — one will be created automatically.',
		displayOptions: { show: { resource: ['message'], operation: ['sendTemplate'] } },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchContacts', searchable: true },
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. contact_abc123',
			},
			{
				displayName: 'By Phone Number',
				name: 'phone',
				type: 'string',
				placeholder: '+919876543210',
			},
		],
	},
	{
		displayName: 'Template',
		name: 'templateId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		description: 'Approved template to send. After selecting, click ↻ in the "Template Variables" section below to load its variables.',
		displayOptions: { show: { resource: ['message'], operation: ['sendTemplate'] } },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchTemplates', searchable: true },
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. template_abc123',
			},
			{
				displayName: 'By Name',
				name: 'name',
				type: 'string',
				placeholder: 'e.g. order_update',
			},
		],
	},

	// ─── TEMPLATE VARIABLES ───────────────────────────────────────────────────
	{
		displayName: 'Template Variables',
		name: 'templateVariables',
		type: 'resourceMapper',
		default: { mappingMode: 'defineBelow', value: null },
		noDataExpression: true,
		description: "Click ↻ Refresh to load what the template needs: the header file's https link and a value for each variable",
		displayOptions: { show: { resource: ['message'], operation: ['sendTemplate'] } },
		typeOptions: {
			resourceMapper: {
				resourceMapperMethod: 'getTemplateFields',
				mode: 'add',
				fieldWords: { singular: 'variable', plural: 'variables' },
				addAllFields: true,
				supportAutoMap: false,
				noFieldsError: 'Select a template above, then click ↻ Refresh to load its variables',
			},
		},
	},
	{
		displayName: 'Options',
		name: 'sendOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['message'], operation: ['sendTemplate'] } },
		options: [
			{
				displayName: 'Dry Run',
				name: 'dryRun',
				type: 'boolean',
				default: true,
				description:
					'Whether to only preview the send (message text, contact, estimated cost) without sending or saving anything',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Same key and body within 24 hours returns the first result and sends nothing again. Leave empty to use one derived from this execution, so n8n retries never double-send.',
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: '',
				placeholder: 'en_US',
				description: 'With a template By Name: needed only when that name exists in more than one language',
			},
		],
	},
];
