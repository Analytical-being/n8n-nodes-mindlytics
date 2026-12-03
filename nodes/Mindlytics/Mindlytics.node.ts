import {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	ResourceMapperField,
	ResourceMapperFields,
} from 'n8n-workflow';

import {
	buildInteractive,
	buildAudienceFilter,
	errorCode,
	fieldsFromRequires,
	idempotencyKey,
	templateVariables,
	uploadMedia,
	wbpApiRequest,
	wbpApiRequestAllItems,
} from './GenericFunctions';
import {
	AccountOperations,
	BroadcastFields,
	BroadcastOperations,
	ContactFields,
	ContactOperations,
	ConversationFields,
	ConversationOperations,
	MediaFields,
	MediaOperations,
	MessageFields,
	MessageOperations,
	TemplateFields,
	TemplateOperations,
} from './descriptions';

export class Mindlytics implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Mindlytics WhatsApp Marketing',
		name: 'mindlytics',
		icon: { light: 'file:mindlytics.svg', dark: 'file:mindlytics.dark.svg' },
		group: ['transform'],
		version: [1, 2],
		defaultVersion: 2,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send WhatsApp messages, manage contacts, templates, and broadcasts via Mindlytics',
		defaults: { name: 'Mindlytics WhatsApp Marketing' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'whatsappBusinessPlatformApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Broadcast', value: 'broadcast' },
					{ name: 'Contact', value: 'contact' },
					{ name: 'Conversation', value: 'conversation' },
					{ name: 'Media', value: 'media' },
					{ name: 'Message', value: 'message' },
					{ name: 'Template', value: 'template' },
				],
				default: 'contact',
			},
			...ContactOperations,
			...ContactFields,
			...MessageOperations,
			...MessageFields,
			...TemplateOperations,
			...TemplateFields,
			...BroadcastOperations,
			...BroadcastFields,
			...ConversationOperations,
			...ConversationFields,
			...MediaOperations,
			...MediaFields,
			...AccountOperations,
		],
	};

	methods = {
		loadOptions: {
			async getTeam(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return teamOptions.call(this);
			},
			async getTeamWithUnassign(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return [{ name: 'Unassign', value: UNASSIGN }, ...(await teamOptions.call(this))];
			},
		},

		listSearch: {
			async searchConversations(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const qs: IDataObject = { limit: 100 };
				if (filter) qs.search = filter;
				const data = await wbpApiRequest.call(this, 'GET', '/api/v1/conversations', {}, qs);
				const conversations = (data.conversations ?? []) as IDataObject[];
				return {
					results: conversations.map((c) => {
						const contact = (c.contact ?? {}) as IDataObject;
						const who = (contact.name as string) || (contact.phoneNumber as string) || (c.id as string);
						return { name: `${who} (${c.status})`, value: c.id as string };
					}),
				};
			},
			async searchContacts(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const qs: IDataObject = { limit: 100 };
				if (filter) qs.search = filter;
				const raw = await this.helpers.httpRequestWithAuthentication.call(
					this,
					'whatsappBusinessPlatformApi',
					{ method: 'GET', url: 'https://wbp-api.mindlytics.in/api/v1/contacts', qs, json: true },
				);
				const data = (raw.data ?? raw) as IDataObject;
				const contacts = (data.contacts ?? []) as IDataObject[];
				return {
					results: contacts.map((c) => ({
						name: ((c.name as string) || (c.phoneNumber as string) || (c.id as string)),
						value: c.id as string,
					})),
				};
			},
			async searchTemplates(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const raw = await this.helpers.httpRequestWithAuthentication.call(
					this,
					'whatsappBusinessPlatformApi',
					{ method: 'GET', url: 'https://wbp-api.mindlytics.in/api/v1/templates', qs: { limit: 100 }, json: true },
				);
				const data = (raw.data ?? raw) as IDataObject;
				let templates = (data.templates ?? []) as IDataObject[];
				if (filter) {
					const q = filter.toLowerCase();
					templates = templates.filter((t) => (t.name as string)?.toLowerCase().includes(q));
				}
				return {
					results: templates.map((t) => ({
						name: t.name as string,
						value: t.id as string,
					})),
				};
			},
		},

		resourceMapping: {
			async getTemplateFields(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
				const raw = this.getCurrentNodeParameter('templateId');
				let templateId = '';
				if (typeof raw === 'string') {
					templateId = raw;
				} else if (raw && typeof raw === 'object') {
					const obj = raw as IDataObject;
					templateId = String(obj.value ?? '');
				}
				// Also try getNodeParameter with extractValue as a fallback
				if (!templateId) {
					try {
						const extracted = this.getNodeParameter('templateId', undefined, { extractValue: true });
						if (extracted && typeof extracted === 'string') templateId = extracted;
					} catch (_) {
						// extractValue fallback is best-effort; failure here is non-fatal
					}
				}
				if (!templateId) return { fields: [] };

				const template = await fetchTemplate.call(this, templateId);
				if (!template) return { fields: [] };

				// v1 reads the template's components (field ids body_1, header_text_var, …); v2 its requires
				const fields = this.getNode().typeVersion < 2
					? buildFields(extractComponents(template))
					: fieldsFromRequires(template.requires as never);

				if (fields.length === 0) {
					return {
						fields: [],
						emptyFieldsNotice: 'No variables needed — proceed to send.',
					};
				}

				return { fields };
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const returnData: INodeExecutionData[] = [];

		const handlers: Record<
			string,
			(this: IExecuteFunctions, operation: string, i: number) => Promise<IDataObject | IDataObject[]>
		> = {
			account: handleAccount,
			broadcast: handleBroadcast,
			contact: handleContact,
			conversation: handleConversation,
			media: handleMedia,
			message: handleMessage,
			template: handleTemplate,
		};

		for (let i = 0; i < items.length; i++) {
			try {
				const result = await handlers[resource].call(this, operation, i);
				const rows = Array.isArray(result) ? result : [result];
				returnData.push(...rows.map((r) => ({ json: r, pairedItem: { item: i } })));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message, code: errorCode(error) },
						pairedItem: { item: i },
					});
					continue;
				}
				// API errors are already NodeApiErrors; anything else becomes a NodeOperationError (both no-op if already wrapped).
				throw error instanceof NodeApiError
					? error
					: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

// ─── CONTACT HANDLERS ────────────────────────────────────────────────────────

async function handleContact(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'create') {
		const phoneNumber = this.getNodeParameter('phoneNumber', i) as string;
		const additional = this.getNodeParameter('additionalFields', i) as IDataObject;

		const body: IDataObject = { phoneNumber };
		if (additional.name) body.name = additional.name;
		if (additional.email) body.email = additional.email;
		if (additional.tags) {
			body.tags = splitCommaList(additional.tags as string);
		}
		if (additional.customFields) {
			body.customFields = parseJsonField(additional.customFields);
		}

		return wbpApiRequest.call(this, 'POST', '/api/v1/contacts', body, {}, idempotencyHeader.call(this, i, body));
	}

	if (operation === 'get') {
		const contactId = this.getNodeParameter('contactId', i) as string;
		return wbpApiRequest.call(this, 'GET', `/api/v1/contacts/${contactId}`);
	}

	if (operation === 'getAll') {
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const filters = this.getNodeParameter('filters', i) as IDataObject;
		const qs = stripEmpty({
			search: filters.search,
			status: filters.status,
			tag: filters.tag,
			sortBy: filters.sortBy,
			sortOrder: filters.sortOrder,
			offset: filters.offset,
		});

		if (returnAll) {
			return wbpApiRequestAllItems.call(this, 'GET', '/api/v1/contacts', 'contacts', {}, qs);
		}

		const limit = this.getNodeParameter('limit', i) as number;
		const response = (await wbpApiRequest.call(this, 'GET', '/api/v1/contacts', {}, {
			...qs,
			limit,
		})) as IDataObject;
		return (response.contacts as IDataObject[]) ?? [];
	}

	if (operation === 'update') {
		const contactId = this.getNodeParameter('contactId', i) as string;
		const fields = this.getNodeParameter('updateFields', i) as IDataObject;

		const body: IDataObject = {};
		if (fields.name) body.name = fields.name;
		if (fields.email) body.email = fields.email;
		if (fields.tags) body.tags = splitCommaList(fields.tags as string);
		if (fields.customFields) body.customFields = parseJsonField(fields.customFields);
		if (fields.status) body.status = fields.status;

		return wbpApiRequest.call(this, 'PATCH', `/api/v1/contacts/${contactId}`, body);
	}

	if (operation === 'delete') {
		const contactId = this.getNodeParameter('contactId', i) as string;
		await wbpApiRequest.call(this, 'DELETE', `/api/v1/contacts/${contactId}`);
		return { success: true };
	}

	if (operation === 'optOut' || operation === 'optIn') {
		const contactId = this.getNodeParameter('contactId', i) as string;
		const reason = (this.getNodeParameter('reason', i, '') as string).trim();
		const path = operation === 'optOut' ? 'opt-out' : 'opt-in';
		return wbpApiRequest.call(this, 'POST', `/api/v1/contacts/${contactId}/${path}`, reason ? { reason } : {});
	}

	if (operation === 'bulkImport') {
		const raw = this.getNodeParameter('contacts', i);
		const contacts = typeof raw === 'string' ? JSON.parse(raw) : raw;
		const body = { contacts };
		return wbpApiRequest.call(this, 'POST', '/api/v1/contacts/bulk', body, {}, idempotencyHeader.call(this, i, body));
	}

	return {};
}

// ─── MESSAGE HANDLERS ────────────────────────────────────────────────────────

async function handleMessage(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject> {
	if (operation === 'get') {
		const messageId = this.getNodeParameter('messageId', i) as string;
		return wbpApiRequest.call(this, 'GET', `/api/v1/messages/${messageId}`);
	}

	if (operation === 'retry') {
		const messageId = this.getNodeParameter('messageId', i) as string;
		return wbpApiRequest.call(this, 'POST', `/api/v1/messages/${messageId}/retry`);
	}

	if (operation === 'sendTemplate') {
		const contactLocator = this.getNodeParameter('contactId', i) as IDataObject;
		const templateLocator = this.getNodeParameter('templateId', i) as IDataObject;
		const options = this.getNodeParameter('sendOptions', i, {}) as IDataObject;
		const templateVars = this.getNodeParameter('templateVariables', i) as {
			value: Record<string, string | null> | null;
		};
		const vars = templateVars.value ?? {};

		const body: IDataObject = {};
		if (templateLocator.mode === 'name') {
			body.templateName = String(templateLocator.value ?? '').trim();
			if (options.language) body.language = options.language;
		} else {
			body.templateId = String(templateLocator.value ?? '').trim();
		}
		if (contactLocator.mode === 'phone') {
			body.phoneNumber = contactLocator.value as string;
		} else {
			body.contactId = contactLocator.value as string;
		}

		if (this.getNode().typeVersion < 2) {
			const parameters = v1MessageParameters(vars);
			if (Object.keys(parameters).length) body.parameters = parameters;
		} else {
			Object.assign(body, templateVariables(vars));
		}

		return wbpApiRequest.call(
			this,
			'POST',
			'/api/v1/messages/template',
			body,
			options.dryRun ? { dry_run: true } : {},
			idempotencyHeader.call(this, i, body, options.idempotencyKey),
		);
	}

	return {};
}

// ─── TEMPLATE HANDLERS ───────────────────────────────────────────────────────

async function handleTemplate(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'get') {
		const templateId = String(this.getNodeParameter('templateId', i)).trim();
		return wbpApiRequest.call(this, 'GET', `/api/v1/templates/${encodeURIComponent(templateId)}`);
	}

	if (operation === 'getAll') {
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const filters = this.getNodeParameter('filters', i) as IDataObject;
		const qs = stripEmpty({
			category: filters.category,
			language: filters.language,
			name: filters.name,
			offset: filters.offset,
		});

		if (returnAll) {
			return wbpApiRequestAllItems.call(this, 'GET', '/api/v1/templates', 'templates', {}, qs);
		}

		const limit = this.getNodeParameter('limit', i) as number;
		const response = (await wbpApiRequest.call(this, 'GET', '/api/v1/templates', {}, {
			...qs,
			limit,
		})) as IDataObject;
		return (response.templates as IDataObject[]) ?? [];
	}

	return {};
}

// ─── BROADCAST HANDLERS ──────────────────────────────────────────────────────

async function handleBroadcast(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'get') {
		const broadcastId = this.getNodeParameter('broadcastId', i) as string;
		return wbpApiRequest.call(this, 'GET', `/api/v1/broadcasts/${broadcastId}`);
	}

	if (operation === 'delete') {
		const broadcastId = this.getNodeParameter('broadcastId', i) as string;
		return wbpApiRequest.call(this, 'DELETE', `/api/v1/broadcasts/${broadcastId}`);
	}

	if (operation === 'getAll') {
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const filters = this.getNodeParameter('filters', i) as IDataObject;
		const qs = stripEmpty({
			status: filters.status,
			offset: filters.offset,
		});

		if (returnAll) {
			return wbpApiRequestAllItems.call(this, 'GET', '/api/v1/broadcasts', 'broadcasts', {}, qs);
		}

		const limit = this.getNodeParameter('limit', i) as number;
		const response = (await wbpApiRequest.call(this, 'GET', '/api/v1/broadcasts', {}, {
			...qs,
			limit,
		})) as IDataObject;
		return (response.broadcasts as IDataObject[]) ?? [];
	}

	if (operation === 'create') {
		const templateId = this.getNodeParameter('templateId', i, '', { extractValue: true }) as string;
		const audienceRaw = this.getNodeParameter('audience', i) as IDataObject;
		const options = this.getNodeParameter('additionalOptions', i) as IDataObject;

		const v1 = this.getNode().typeVersion < 2;
		const audience: IDataObject = v1 ? v1Audience(audienceRaw) : { filter: buildAudienceFilter(audienceRaw) };

		const body: IDataObject = { templateId, audience };

		if (options.name) body.name = options.name;
		if (options.scheduledAt) body.scheduledAt = options.scheduledAt;

		// Read template variables from the resourceMapper
		const templateVars = this.getNodeParameter('templateVariables', i) as {
			value: Record<string, string | null> | null;
		};
		const vars = templateVars?.value ?? {};

		const mappingsRaw = options.contactFieldMappings as IDataObject | undefined;
		if (v1) {
			const parameters = v1BroadcastParameters(vars);
			if (Object.keys(parameters).length) body.parameters = parameters;
			if (mappingsRaw?.mappings) {
				body.contactFieldMappings = (mappingsRaw.mappings as IDataObject[]).map((m) =>
					stripEmpty({
						apiKey: m.apiKey as string,
						contactField: m.contactField as string,
						fallbackValue: m.fallbackValue as string,
					}),
				);
			}
		} else {
			Object.assign(body, templateVariables(vars, (mappingsRaw?.mappings as IDataObject[] | undefined) ?? []));
		}

		return wbpApiRequest.call(
			this,
			'POST',
			'/api/v1/broadcasts',
			body,
			options.dryRun ? { dry_run: true } : {},
			idempotencyHeader.call(this, i, body, options.idempotencyKey),
		);
	}

	return {};
}

// ─── CONVERSATION HANDLERS ───────────────────────────────────────────────────

const UNASSIGN = '__unassign__';

async function handleConversation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'getAll') {
		const filters = this.getNodeParameter('filters', i) as IDataObject;
		const qs = stripEmpty({
			status: filters.status,
			phone: filters.phone,
			assignedToId: filters.assignedToId,
			unassigned: filters.unassigned === true ? true : undefined,
			search: filters.search,
		});
		return listOrAll.call(this, i, '/api/v1/conversations', 'conversations', qs);
	}

	const id = await resolveConversationId.call(this, i);
	const base = `/api/v1/conversations/${id}`;

	if (operation === 'get') return wbpApiRequest.call(this, 'GET', base);

	if (operation === 'getMessages') {
		const filters = this.getNodeParameter('messageFilters', i) as IDataObject;
		const qs = stripEmpty({ direction: filters.direction, since: filters.since });
		return listOrAll.call(this, i, `${base}/messages`, 'messages', qs);
	}

	if (operation === 'update') {
		const fields = this.getNodeParameter('updateFields', i) as IDataObject;
		const body: IDataObject = {};
		if (fields.status) body.status = fields.status;
		if (fields.assignedToId) body.assignedToId = fields.assignedToId === UNASSIGN ? null : fields.assignedToId;
		if (!Object.keys(body).length) {
			throw new NodeOperationError(this.getNode(), 'Add a Status or Assign To under Update Fields', {
				itemIndex: i,
			});
		}
		return wbpApiRequest.call(this, 'PATCH', base, body);
	}

	if (operation === 'markRead') {
		const typing = this.getNodeParameter('typing', i) as boolean;
		return wbpApiRequest.call(this, 'POST', `${base}/read`, typing ? { typing: true } : {});
	}

	if (operation === 'reply' || operation === 'sendInteractive') {
		const text = this.getNodeParameter('text', i) as string;
		const body: IDataObject = {};
		if (text) body.text = text;

		if (operation === 'reply') {
			const attachment = this.getNodeParameter('attachment', i) as string;
			if (attachment === 'binary') {
				const binaryPropertyName = this.getNodeParameter('binaryPropertyName', i) as string;
				body.mediaId = (await uploadMedia.call(this, i, binaryPropertyName)).mediaId;
			} else if (attachment === 'mediaId') {
				body.mediaId = this.getNodeParameter('mediaId', i) as string;
			}
			if (!body.text && !body.mediaId) {
				throw new NodeOperationError(this.getNode(), 'Add a Text or an Attachment', { itemIndex: i });
			}
		} else {
			if (!body.text) throw new NodeOperationError(this.getNode(), 'Body Text is required', { itemIndex: i });
			const type = this.getNodeParameter('interactiveType', i) as string;
			const options = this.getNodeParameter('interactiveOptions', i) as IDataObject;
			try {
				body.interactive = buildInteractive(type, {
					buttons:
						type === 'button'
							? (((this.getNodeParameter('buttons', i) as IDataObject).button ?? []) as Array<{
									id: string;
									title: string;
								}>)
							: undefined,
					buttonText: type === 'list' ? (this.getNodeParameter('buttonText', i) as string) : undefined,
					sections: type === 'list' ? this.getNodeParameter('sections', i) : undefined,
					displayText: type === 'cta_url' ? (this.getNodeParameter('displayText', i) as string) : undefined,
					url: type === 'cta_url' ? (this.getNodeParameter('url', i) as string) : undefined,
					footer: options.footer as string | undefined,
				});
			} catch (error) {
				throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
			}
		}

		try {
			return await wbpApiRequest.call(this, 'POST', `${base}/messages`, body, {}, idempotencyHeader.call(this, i, body));
		} catch (error) {
			if (errorCode(error) === 'WINDOW_CLOSED') {
				(error as { description?: string }).description =
					'The 24-hour reply window is closed. Use Message → Send Template instead, or check $json.replyWindow.open with Conversation → Get first.';
			}
			throw new NodeApiError(this.getNode(), error as JsonObject);
		}
	}

	return {};
}

async function resolveConversationId(this: IExecuteFunctions, i: number): Promise<string> {
	const locator = this.getNodeParameter('conversationId', i) as IDataObject;
	const value = String(locator.value ?? '').trim();
	if (locator.mode !== 'phone') return value;

	const data = await wbpApiRequest.call(this, 'GET', '/api/v1/conversations', {}, { phone: value, limit: 1 });
	const conversation = ((data.conversations ?? []) as IDataObject[])[0];
	if (!conversation) {
		throw new NodeOperationError(this.getNode(), `No conversation with phone number ${value}`, { itemIndex: i });
	}
	return conversation.id as string;
}

// ─── MEDIA / ACCOUNT HANDLERS ────────────────────────────────────────────────

async function handleMedia(this: IExecuteFunctions, operation: string, i: number): Promise<IDataObject> {
	if (operation === 'upload') {
		return uploadMedia.call(this, i, this.getNodeParameter('binaryPropertyName', i) as string);
	}
	return {};
}

async function handleAccount(
	this: IExecuteFunctions,
	operation: string,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'getMe') return wbpApiRequest.call(this, 'GET', '/api/v1/me');
	if (operation === 'getTeam') {
		return ((await wbpApiRequest.call(this, 'GET', '/api/v1/team')).team ?? []) as IDataObject[];
	}
	return {};
}

async function teamOptions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const team = ((await wbpApiRequest.call(this, 'GET', '/api/v1/team')).team ?? []) as IDataObject[];
	return team.map((t) => ({ name: `${t.name} (${t.email})`, value: t.id as string }));
}

// ─── UTILITIES ───────────────────────────────────────────────────────────────

async function listOrAll(
	this: IExecuteFunctions,
	i: number,
	endpoint: string,
	itemsKey: string,
	qs: IDataObject,
): Promise<IDataObject[]> {
	if (this.getNodeParameter('returnAll', i) as boolean) {
		return wbpApiRequestAllItems.call(this, 'GET', endpoint, itemsKey, {}, qs);
	}
	const limit = this.getNodeParameter('limit', i) as number;
	const data = await wbpApiRequest.call(this, 'GET', endpoint, {}, { ...qs, limit: Math.min(limit, 100) });
	return ((data[itemsKey] as IDataObject[]) ?? []).slice(0, limit);
}

function idempotencyHeader(this: IExecuteFunctions, i: number, body: unknown, custom?: unknown): IDataObject {
	const key = (custom as string) || idempotencyKey(this.getExecutionId(), this.getNode().name, i, body);
	return { 'Idempotency-Key': key };
}

function stripEmpty(obj: IDataObject): IDataObject {
	return Object.fromEntries(
		Object.entries(obj).filter(([, v]) => v !== undefined && v !== '' && v !== null),
	);
}

function splitCommaList(value: string): string[] {
	return value
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

function parseJsonField(value: unknown): IDataObject {
	if (typeof value === 'object' && value !== null) return value as IDataObject;
	if (typeof value === 'string') {
		try {
			return JSON.parse(value);
		} catch {
			return {};
		}
	}
	return {};
}

// Fetch the full raw template object from the backend, trying both individual and list endpoints.
async function fetchTemplate(
	this: ILoadOptionsFunctions,
	templateId: string,
): Promise<IDataObject | null> {
	// 1. Try the individual template endpoint
	try {
		const res = await this.helpers.httpRequestWithAuthentication.call(
			this,
			'whatsappBusinessPlatformApi',
			{ method: 'GET', url: `https://wbp-api.mindlytics.in/api/v1/templates/${templateId}`, json: true },
		) as IDataObject;
		const data = (res.data ?? res) as IDataObject;
		const tmpl = (data.template ?? data) as IDataObject;
		if (tmpl.requires !== undefined || tmpl.componentData !== undefined || tmpl.components !== undefined) return tmpl;
	} catch {
		// fall through to list endpoint
	}

	// 2. Fall back to the documented list endpoint
	try {
		const res = await this.helpers.httpRequestWithAuthentication.call(
			this,
			'whatsappBusinessPlatformApi',
			{ method: 'GET', url: 'https://wbp-api.mindlytics.in/api/v1/templates', qs: { limit: 100 }, json: true },
		) as IDataObject;
		const data = (res.data ?? res) as IDataObject;
		const templates = (data.templates ?? []) as IDataObject[];
		return templates.find((t) => String(t.id) === String(templateId) || t.name === templateId) ?? null;
	} catch {
		return null;
	}
}

// ─── NODE VERSION 1 (the 0.2.2 request shapes, kept so existing workflows run unchanged) ───

function v1Audience(audienceRaw: IDataObject): IDataObject {
	const audience: IDataObject = {};
	if (audienceRaw.tagIds) {
		audience.tagIds = splitCommaList(audienceRaw.tagIds as string);
	}
	if (audienceRaw.language) audience.language = audienceRaw.language;
	if (audienceRaw.timezone) audience.timezone = audienceRaw.timezone;
	if (audienceRaw.source) audience.source = audienceRaw.source;
	if (audienceRaw.email) audience.email = audienceRaw.email;
	if (audienceRaw.customFields) {
		audience.customFields = parseJsonField(audienceRaw.customFields);
	}
	return audience;
}

function v1MessageParameters(vars: Record<string, string | null>): IDataObject {
	const parameters: IDataObject = {};
	if (vars.header_text_var) parameters.header = [vars.header_text_var];
	if (vars.header_media_url) parameters.headerMediaUrl = vars.header_media_url;
	const bodyArr: string[] = [];
	for (let n = 1; vars[`body_${n}`] !== undefined; n++) bodyArr.push(String(vars[`body_${n}`] ?? ''));
	if (bodyArr.length) parameters.body = bodyArr;
	const namedBody: Record<string, string> = {};
	for (const [key, val] of Object.entries(vars)) {
		if (key.startsWith('body_named_')) namedBody[key.slice('body_named_'.length)] = String(val ?? '');
	}
	if (Object.keys(namedBody).length) parameters.namedBody = namedBody;
	const buttonArr: string[] = [];
	for (let n = 1; vars[`button_${n}`] !== undefined; n++) buttonArr.push(String(vars[`button_${n}`] ?? ''));
	if (buttonArr.length) parameters.buttons = buttonArr;
	return parameters;
}

function v1BroadcastParameters(vars: Record<string, string | null>): IDataObject {
	const parameters: IDataObject = {};
	if (vars.header_text_var) parameters.header = [vars.header_text_var];
	if (vars.header_media_url) parameters.header = [vars.header_media_url];
	const bodyArr: string[] = [];
	for (let n = 1; vars[`body_${n}`] !== undefined; n++) bodyArr.push(String(vars[`body_${n}`] ?? ''));
	if (bodyArr.length) parameters.body = bodyArr;
	const buttonArr: string[] = [];
	for (let n = 1; vars[`button_${n}`] !== undefined; n++) buttonArr.push(String(vars[`button_${n}`] ?? ''));
	if (buttonArr.length) parameters.buttons = buttonArr;
	return parameters;
}

// Build ResourceMapperFields from a parsed components array.
function buildFields(components: IDataObject[]): ResourceMapperField[] {
	const fields: ResourceMapperField[] = [];

	const header = components.find((c) => (c.type as string)?.toUpperCase() === 'HEADER') as IDataObject | undefined;
	if (header) {
		const format = ((header.format as string) ?? '').toUpperCase();
		if (format === 'TEXT' && typeof header.text === 'string' && header.text.includes('{{')) {
			fields.push({ id: 'header_text_var', displayName: 'Header — Text Variable ({{1}})', required: true, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false });
		} else if (format === 'IMAGE' || format === 'VIDEO' || format === 'DOCUMENT') {
			const label = format.charAt(0) + format.slice(1).toLowerCase();
			fields.push({ id: 'header_media_url', displayName: `Header — ${label} URL`, required: true, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false });
		}
	}

	const body = components.find((c) => (c.type as string)?.toUpperCase() === 'BODY') as IDataObject | undefined;
	if (body) {
		const bodyText = (body.text as string) ?? '';
		const namedMatches = [...bodyText.matchAll(/\{\{([a-zA-Z_]\w*)\}\}/g)];
		if (namedMatches.length) {
			for (const m of namedMatches) {
				fields.push({ id: `body_named_${m[1]}`, displayName: `Body — {{${m[1]}}}`, required: true, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false });
			}
		} else {
			const nums = [...new Set([...bodyText.matchAll(/\{\{(\d+)\}\}/g)].map((m) => parseInt(m[1], 10)))].sort((a, b) => a - b);
			for (const num of nums) {
				fields.push({ id: `body_${num}`, displayName: `Body — {{${num}}}`, required: true, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false });
			}
		}
	}

	const buttonsComp = components.find((c) => (c.type as string)?.toUpperCase() === 'BUTTONS') as IDataObject | undefined;
	if (buttonsComp) {
		const buttons = (buttonsComp.buttons ?? []) as IDataObject[];
		let dynIdx = 1;
		for (const btn of buttons) {
			if (typeof btn.url === 'string' && btn.url.includes('{{')) {
				fields.push({ id: `button_${dynIdx}`, displayName: `Button ${dynIdx} — Dynamic URL Suffix`, required: true, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false });
				dynIdx++;
			}
		}
	}

	return fields;
}

// Extract a normalised components array from a raw template object.
// Handles every known format the Mindlytics API may return.
function extractComponents(template: IDataObject): IDataObject[] {
	// Check all candidate source fields
	for (const sourceKey of ['components', 'componentData']) {
		let raw: unknown = template[sourceKey];

		// Unwrap JSON string (APIs sometimes store objects as stringified JSON)
		if (typeof raw === 'string') {
			try { raw = JSON.parse(raw); } catch { continue; }
		}

		if (!raw || typeof raw !== 'object') continue;

		// Already an array of component objects
		if (Array.isArray(raw)) {
			return raw as IDataObject[];
		}

		const obj = raw as Record<string, unknown>;

		// Nested components array: { components: [...] }
		if (Array.isArray(obj.components)) {
			return obj.components as IDataObject[];
		}

		// Mindlytics API format: numeric-indexed object { "0": {type:"HEADER",...}, "1": {type:"BODY",...} }
		// Each value already carries its own `type` field — just extract the values as an array.
		const keys = Object.keys(obj);
		if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
			return Object.values(obj) as IDataObject[];
		}

		// Named-key fallback: { header: {...}, body: {...}, buttons: [...] }
		const result: IDataObject[] = [];
		for (const [key, val] of Object.entries(obj)) {
			if (!val) continue;
			if (Array.isArray(val)) {
				result.push({ type: key.toUpperCase(), buttons: val });
			} else if (typeof val === 'object') {
				result.push({ ...(val as IDataObject), type: key.toUpperCase() });
			}
		}
		if (result.length) return result;
	}

	return [];
}
