import { INodeProperties } from 'n8n-workflow';

export const BroadcastOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['broadcast'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create and trigger a broadcast campaign',
				action: 'Create a broadcast',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Cancel a scheduled or queued broadcast, or delete a finished one with its report',
				action: 'Delete a broadcast',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get broadcast status and analytics',
				action: 'Get a broadcast',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List broadcast campaigns',
				action: 'Get many broadcasts',
			},
		],
		default: 'create',
	},
];

export const BroadcastFields: INodeProperties[] = [
	// ─── GET ─────────────────────────────────────────────────────────────────
	{
		displayName: 'Broadcast ID',
		name: 'broadcastId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['broadcast'], operation: ['get', 'delete'] } },
	},

	// ─── GET ALL ─────────────────────────────────────────────────────────────
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: { show: { resource: ['broadcast'], operation: ['getAll'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: {
			show: { resource: ['broadcast'], operation: ['getAll'], returnAll: [false] },
		},
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['broadcast'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Cancelled', value: 'CANCELLED' },
					{ name: 'Draft', value: 'DRAFT' },
					{ name: 'Failed', value: 'FAILED' },
					{ name: 'Paused', value: 'PAUSED' },
					{ name: 'Queued', value: 'QUEUED' },
					{ name: 'Scheduled', value: 'SCHEDULED' },
					{ name: 'Sending', value: 'SENDING' },
					{ name: 'Sent', value: 'SENT' },
				],
				default: 'SENT',
				description: 'Filter by broadcast status',
			},
			{
				displayName: 'Offset',
				name: 'offset',
				type: 'number',
				typeOptions: { minValue: 0 },
				default: 0,
				description: 'Number of results to skip for manual pagination',
			},
		],
	},

	// ─── CREATE ──────────────────────────────────────────────────────────────
	{
		displayName: 'Template',
		name: 'templateId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		description: 'Approved template to use for this broadcast',
		displayOptions: { show: { resource: ['broadcast'], operation: ['create'] } },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: {
					searchListMethod: 'searchTemplates',
					searchable: true,
				},
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. template_abc123',
			},
		],
	},
	{
		displayName: 'Audience',
		name: 'audience',
		type: 'collection',
		placeholder: 'Add Audience Filter',
		default: {},
		description:
			"Who receives it, with the Mindlytics campaign page's filter. Every part must match; no parts means everyone who can get a campaign. Opted-out, blocked and inactive contacts are always left out.",
		displayOptions: { show: { resource: ['broadcast'], operation: ['create'], '@version': [2] } },
		options: [
			{
				displayName: 'Tag Names',
				name: 'tagNames',
				type: 'string',
				default: '',
				placeholder: 'vip, diwali-2026',
				description: 'Comma-separated tag names (any case)',
			},
			{
				displayName: 'Tag Match',
				name: 'tagMatch',
				type: 'options',
				options: [
					{ name: 'Has Any of the Tags', value: 'any' },
					{ name: 'Has All of the Tags', value: 'all' },
				],
				default: 'any',
			},
			{
				displayName: 'Custom Field Conditions',
				name: 'fieldConditions',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				description:
					'Up to 10 conditions on custom fields (e.g. city). Values match exactly: list every spelling (the field filter on the Mindlytics Contacts page shows them all).',
				options: [
					{
						name: 'conditions',
						displayName: 'Condition',
						values: [
							{ displayName: 'Field Key', name: 'key', type: 'string', required: true, default: '', placeholder: 'city' },
							{
								displayName: 'Operator',
								name: 'op',
								type: 'options',
								options: [
									{ name: 'Date After', value: 'after' },
									{ name: 'Date Before', value: 'before' },
									{ name: 'Is Any Of', value: 'any' },
									{ name: 'Is Empty', value: 'empty' },
									{ name: 'Is None Of', value: 'none' },
									{ name: 'Is Set', value: 'set' },
								],
								default: 'any',
							},
							{
								displayName: 'Values',
								name: 'values',
								type: 'string',
								default: '',
								placeholder: 'SURENDRANAGAR, SURENDRANAGR',
								description: 'Comma-separated, for Is Any Of / Is None Of',
							},
							{
								displayName: 'Date',
								name: 'date',
								type: 'string',
								default: '',
								placeholder: '2026-12-01',
								description: 'YYYY-MM-DD, for Date After / Date Before',
							},
						],
					},
				],
			},
			{
				displayName: 'More Filter Parts (JSON)',
				name: 'filterJson',
				type: 'json',
				default: '{}',
				description:
					'Other parts of the filter, e.g. {"lastSeen":{"after":"2026-11-01"},"orders":{"min":1},"excludeMarketingWithinHours":24}. See the API docs for every part.',
			},
		],
	},
	// v1 audience (node version 1 keeps its original filters)
	{
		displayName: 'Audience',
		name: 'audience',
		type: 'collection',
		placeholder: 'Add Audience Filter',
		default: {},
		required: true,
		description:
			'Define who receives this broadcast. At least one filter is required. Filters are combined with AND logic.',
		displayOptions: { show: { resource: ['broadcast'], operation: ['create'], '@version': [1] } },
		options: [
			{
				displayName: 'Custom Fields Filter (JSON)',
				name: 'customFields',
				type: 'json',
				default: '{}',
				description: 'Filter by custom field values, e.g. {"plan":"premium"}',
			},
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
				description: 'Filter contacts by exact email match',
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: '',
				placeholder: 'en',
				description: 'Filter contacts by language code',
			},
			{
				displayName: 'Source',
				name: 'source',
				type: 'options',
				options: [
					{ name: 'API', value: 'API' },
					{ name: 'Broadcast', value: 'BROADCAST' },
					{ name: 'Chat', value: 'CHAT' },
					{ name: 'Google Sheets', value: 'GOOGLE_SHEETS' },
					{ name: 'Import', value: 'IMPORT' },
					{ name: 'Manual', value: 'MANUAL' },
					{ name: 'Shopify', value: 'SHOPIFY' },
					{ name: 'Webhook', value: 'WEBHOOK' },
				],
				default: 'MANUAL',
				description: 'Filter contacts by how they were added',
			},
			{
				displayName: 'Tag IDs',
				name: 'tagIds',
				type: 'string',
				default: '',
				placeholder: 'uuid1, uuid2',
				description: 'Comma-separated list of tag UUIDs to target',
			},
			{
				displayName: 'Timezone',
				name: 'timezone',
				type: 'string',
				default: '',
				placeholder: 'Asia/Kolkata',
				description: 'Filter contacts by timezone (IANA format)',
			},
		],
	},
	// ─── TEMPLATE VARIABLES (auto-detected) ─────────────────────────────────
	{
		displayName: 'Template Variables',
		name: 'templateVariables',
		type: 'resourceMapper',
		default: { mappingMode: 'defineBelow', value: null },
		noDataExpression: true,
		description: "Click ↻ Refresh to load what the template needs: the header file's https link and each variable. A filled field is the same value for everyone; to use each contact's own value, leave it empty and add a Contact Field Mapping for its key below.",
		displayOptions: { show: { resource: ['broadcast'], operation: ['create'] } },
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
		displayName: 'Additional Options',
		name: 'additionalOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['broadcast'], operation: ['create'], '@version': [2] } },
		options: [
			{
				displayName: 'Broadcast Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'Display name for this campaign. Auto-generated if left empty.',
			},
			{
				displayName: 'Contact Field Mappings',
				name: 'contactFieldMappings',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				description:
					"Fill a template variable from each contact's own field. The fallback is required: it is used when a contact's field is empty.",
				options: [
					{
						name: 'mappings',
						displayName: 'Mapping',
						values: [
							{
								displayName: 'Parameter Key',
								name: 'variableKey',
								type: 'string',
								required: true,
								default: '',
								placeholder: 'param_1',
								description:
									'The variable key, as shown on its field above (param_1, header_param_1, body_named_city, button_0_url_1, …)',
							},
							{
								displayName: 'Contact Field',
								name: 'contactField',
								type: 'string',
								required: true,
								default: '',
								placeholder: 'customField.city',
								description:
									'Contact field to read from: name, phoneNumber, email, language, timezone, source, or customField.fieldName',
							},
							{
								displayName: 'Fallback Value',
								name: 'fallbackValue',
								type: 'string',
								required: true,
								default: '',
								description: "Value used when a contact's field is empty (required)",
							},
						],
					},
				],
			},
			{
				displayName: 'Dry Run',
				name: 'dryRun',
				type: 'boolean',
				default: true,
				description:
					'Whether to only preview (recipient count, estimated Meta cost) without sending or saving anything',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Same key and body within 24 hours returns the first result and creates nothing again. Leave empty to use one derived from this execution.',
			},
			{
				displayName: 'Scheduled At',
				name: 'scheduledAt',
				type: 'dateTime',
				default: '',
				description: 'Schedule the broadcast for a future date/time. Leave empty to send immediately.',
			},
		],
	},
	// v1 options (Contact Field Mappings keyed by apiKey)
	{
		displayName: 'Additional Options',
		name: 'additionalOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['broadcast'], operation: ['create'], '@version': [1] } },
		options: [
			{
				displayName: 'Broadcast Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'Display name for this campaign. Auto-generated if left empty.',
			},
			{
				displayName: 'Contact Field Mappings',
				name: 'contactFieldMappings',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				description:
					'Map template parameters to per-contact field values for personalisation',
				options: [
					{
						name: 'mappings',
						displayName: 'Mapping',
						values: [
							{
								displayName: 'Parameter Key',
								name: 'apiKey',
								type: 'string',
								typeOptions: { password: true },
								default: '',
								placeholder: 'param_1',
								description:
									'Template parameter key (param_1, header_param_1, button_0_url_1, …)',
							},
							{
								displayName: 'Contact Field',
								name: 'contactField',
								type: 'string',
								default: '',
								placeholder: 'customField.discountCode',
								description:
									'Contact field to read from (name, email, customField.fieldName)',
							},
							{
								displayName: 'Fallback Value',
								name: 'fallbackValue',
								type: 'string',
								default: '',
								description: 'Value to use when the contact field is empty',
							},
						],
					},
				],
			},
			{
				displayName: 'Dry Run',
				name: 'dryRun',
				type: 'boolean',
				default: true,
				description:
					'Whether to only preview (recipient count, estimated Meta cost) without sending or saving anything',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Same key and body within 24 hours returns the first result and creates nothing again. Leave empty to use one derived from this execution.',
			},
			{
				displayName: 'Scheduled At',
				name: 'scheduledAt',
				type: 'dateTime',
				default: '',
				description: 'Schedule the broadcast for a future date/time. Leave empty to send immediately.',
			},
		],
	},
];
