import { INodeProperties } from 'n8n-workflow';

const show = (operation: string[]) => ({ show: { resource: ['conversation'], operation } });

export const ConversationOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['conversation'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get a conversation, including whether its 24-hour reply window is open',
				action: 'Get a conversation',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List conversations, newest activity first',
				action: 'Get many conversations',
			},
			{
				name: 'Get Messages',
				value: 'getMessages',
				description: 'List the messages of a conversation, newest first',
				action: 'Get messages of a conversation',
			},
			{
				name: 'Mark Read',
				value: 'markRead',
				description: 'Show the customer blue ticks, and optionally "typing…"',
				action: 'Mark a conversation read',
			},
			{
				name: 'Reply',
				value: 'reply',
				description:
					'Send a free-form text or file reply (only within 24 hours of the customer\'s last message). Stops the AI agent on this chat.',
				action: 'Reply in a conversation',
			},
			{
				name: 'Send Interactive',
				value: 'sendInteractive',
				description:
					'Send reply buttons, a list or a link button (only within 24 hours of the customer\'s last message). Stops the AI agent on this chat.',
				action: 'Send an interactive message',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Resolve, reopen or assign a conversation',
				action: 'Update a conversation',
			},
		],
		default: 'reply',
	},
];

export const ConversationFields: INodeProperties[] = [
	{
		displayName: 'Conversation',
		name: 'conversationId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		description:
			'After a Mindlytics Trigger, use By ID with the conversation ID from the event, or By Phone Number',
		displayOptions: show(['get', 'getMessages', 'markRead', 'reply', 'sendInteractive', 'update']),
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchConversations', searchable: true },
			},
			{ displayName: 'By ID', name: 'id', type: 'string', placeholder: 'e.g. 5d4c3b2a-1f0e-…' },
			{ displayName: 'By Phone Number', name: 'phone', type: 'string', placeholder: '+919876543210' },
		],
	},

	// ─── GET MANY / GET MESSAGES ──────────────────────────────────────────────
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: show(['getAll', 'getMessages']),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: {
			show: { resource: ['conversation'], operation: ['getAll', 'getMessages'], returnAll: [false] },
		},
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(['getAll']),
		options: [
			{
				displayName: 'Assigned To Name or ID',
				name: 'assignedToId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTeam' },
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Phone',
				name: 'phone',
				type: 'string',
				default: '',
				placeholder: '+919876543210',
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Search by contact name or phone',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Closed', value: 'CLOSED' },
					{ name: 'Open', value: 'OPEN' },
					{ name: 'Pending', value: 'PENDING' },
					{ name: 'Resolved', value: 'RESOLVED' },
				],
				default: 'OPEN',
			},
			{
				displayName: 'Unassigned Only',
				name: 'unassigned',
				type: 'boolean',
				default: true,
				description: 'Whether to return only conversations with no teammate assigned',
			},
		],
	},
	{
		displayName: 'Filters',
		name: 'messageFilters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(['getMessages']),
		options: [
			{
				displayName: 'Direction',
				name: 'direction',
				type: 'options',
				options: [
					{ name: 'Inbound', value: 'inbound' },
					{ name: 'Outbound', value: 'outbound' },
				],
				default: 'inbound',
			},
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
				description: 'Only messages after this time',
			},
		],
	},

	// ─── UPDATE ──────────────────────────────────────────────────────────────
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(['update']),
		options: [
			{
				displayName: 'Assign To Name or ID',
				name: 'assignedToId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTeamWithUnassign' },
				default: '',
				description:
					'Teammate to assign, or "Unassign". Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Closed', value: 'CLOSED' },
					{ name: 'Open', value: 'OPEN' },
					{ name: 'Pending', value: 'PENDING' },
					{ name: 'Resolved', value: 'RESOLVED' },
				],
				default: 'RESOLVED',
			},
		],
	},

	// ─── REPLY ───────────────────────────────────────────────────────────────
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		description: 'Message text (up to 4096 characters). With a file, this is its caption.',
		displayOptions: show(['reply']),
	},
	{
		displayName: 'Attachment',
		name: 'attachment',
		type: 'options',
		options: [
			{ name: 'None', value: 'none' },
			{ name: 'Upload From Binary Data', value: 'binary' },
			{ name: 'Media ID', value: 'mediaId', description: 'A file already uploaded with Media → Upload' },
		],
		default: 'none',
		displayOptions: show(['reply']),
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		description: 'Name of the binary field that holds the file (up to 16 MB)',
		displayOptions: { show: { resource: ['conversation'], operation: ['reply'], attachment: ['binary'] } },
	},
	{
		displayName: 'Media ID',
		name: 'mediaId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { resource: ['conversation'], operation: ['reply'], attachment: ['mediaId'] } },
	},

	// ─── SEND INTERACTIVE ────────────────────────────────────────────────────
	{
		displayName: 'Type',
		name: 'interactiveType',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Reply Buttons', value: 'button', description: 'Up to 3 buttons' },
			{ name: 'List', value: 'list', description: 'A menu of up to 10 rows' },
			{ name: 'Link Button', value: 'cta_url', description: 'One button that opens a URL' },
		],
		default: 'button',
		displayOptions: show(['sendInteractive']),
	},
	{
		displayName: 'Body Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		required: true,
		description: 'The message shown above the buttons (up to 4096 characters)',
		displayOptions: show(['sendInteractive']),
	},
	{
		displayName: 'Buttons',
		name: 'buttons',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, maxValue: 3 },
		default: {},
		placeholder: 'Add Button',
		// eslint-disable-next-line n8n-nodes-base/node-param-description-miscased-id -- field path users type
		description:
			'When the customer taps one, message.received carries data.message.reply.id. Branch on that ID, not on the text.',
		displayOptions: { show: { resource: ['conversation'], operation: ['sendInteractive'], interactiveType: ['button'] } },
		options: [
			{
				name: 'button',
				displayName: 'Button',
				values: [
					{ displayName: 'ID', name: 'id', type: 'string', default: '', description: 'Up to 256 characters' },
					{ displayName: 'Title', name: 'title', type: 'string', default: '', description: 'Up to 20 characters' },
				],
			},
		],
	},
	{
		displayName: 'Button Text',
		name: 'buttonText',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'See options',
		description: 'Label of the button that opens the list (up to 20 characters)',
		displayOptions: { show: { resource: ['conversation'], operation: ['sendInteractive'], interactiveType: ['list'] } },
	},
	{
		displayName: 'Sections (JSON)',
		name: 'sections',
		type: 'json',
		default:
			'[\n  {\n    "title": "Tomorrow",\n    "rows": [\n      { "id": "am", "title": "Morning", "description": "9 am to 1 pm" },\n      { "id": "pm", "title": "Evening", "description": "4 pm to 8 pm" }\n    ]\n  }\n]',
		required: true,
		// eslint-disable-next-line n8n-nodes-base/node-param-description-miscased-id -- field path users type
		description:
			'1 to 10 sections, at most 10 rows in total. Section title ≤24, row ID ≤200, row title ≤24, row description ≤72 characters. A pick comes back as data.message.reply.id.',
		displayOptions: { show: { resource: ['conversation'], operation: ['sendInteractive'], interactiveType: ['list'] } },
	},
	{
		displayName: 'Display Text',
		name: 'displayText',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'Track order',
		description: 'The button label (up to 20 characters)',
		displayOptions: { show: { resource: ['conversation'], operation: ['sendInteractive'], interactiveType: ['cta_url'] } },
	},
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'https://example.com/track/123',
		displayOptions: { show: { resource: ['conversation'], operation: ['sendInteractive'], interactiveType: ['cta_url'] } },
	},
	{
		displayName: 'Options',
		name: 'interactiveOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['sendInteractive']),
		options: [
			{
				displayName: 'Footer',
				name: 'footer',
				type: 'string',
				default: '',
				description: 'Small grey text under the message (up to 60 characters)',
			},
		],
	},

	// ─── MARK READ ───────────────────────────────────────────────────────────
	{
		displayName: 'Show Typing',
		name: 'typing',
		type: 'boolean',
		default: false,
		description: 'Whether to also show "typing…" for up to 25 seconds or until you reply',
		displayOptions: show(['markRead']),
	},
];
