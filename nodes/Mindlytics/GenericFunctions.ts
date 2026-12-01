import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
	jsonParse,
} from 'n8n-workflow';

export const BASE_URL = 'https://wbp-api.mindlytics.in';

type Ctx = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions | IWebhookFunctions;

export async function wbpApiRequest(
	this: Ctx,
	method: IHttpRequestMethods,
	endpoint: string,
	body: IDataObject | Buffer = {},
	qs: IDataObject = {},
	headers: IDataObject = {},
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${endpoint}`,
		json: true,
	};

	if (Buffer.isBuffer(body) || Object.keys(body).length) {
		options.body = body;
	} else if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
		// n8n drops an empty {} body and axios then sends a form content type, which the API
		// refuses (UNSUPPORTED_MEDIA_TYPE). Send an explicit empty JSON object.
		options.body = '{}';
		headers = { 'Content-Type': 'application/json', ...headers };
	}
	if (Object.keys(qs).length) options.qs = qs;
	if (Object.keys(headers).length) options.headers = headers;

	try {
		const response = await this.helpers.httpRequestWithAuthentication.call(
			this,
			'whatsappBusinessPlatformApi',
			options,
		);
		return ((response as IDataObject).data ?? {}) as IDataObject;
	} catch (error) {
		throw enrichError(error);
	}
}

// httpRequestWithAuthentication already throws a NodeApiError (re-wrapping it is a no-op),
// with the API body in context.data. Put Mindlytics' code/hint/request_id where users see them.
function enrichError(error: unknown): unknown {
	const e = error as {
		message?: string;
		description?: string;
		context?: { data?: IDataObject };
		cause?: { response?: { data?: IDataObject; headers?: IDataObject } };
	};
	const data = e.context?.data ?? e.cause?.response?.data;
	const apiErr = data?.error as IDataObject | undefined;
	if (!apiErr || typeof apiErr !== 'object') return error;

	if (apiErr.code) e.message = `[${apiErr.code}] ${apiErr.message ?? e.message}`;
	const retryAfter = e.cause?.response?.headers?.['retry-after'];
	const parts = [
		apiErr.hint as string,
		retryAfter ? `Retry after ${retryAfter} seconds.` : '',
		apiErr.request_id ? `Request ID: ${apiErr.request_id}` : '',
	].filter(Boolean);
	if (parts.length) e.description = parts.join(' ');
	return error;
}

export function errorCode(error: unknown): string | undefined {
	const e = error as { context?: { data?: IDataObject }; httpCode?: string | null };
	return ((e.context?.data?.error as IDataObject | undefined)?.code as string) ?? undefined;
}

export async function wbpApiRequestAllItems(
	this: Ctx,
	method: IHttpRequestMethods,
	endpoint: string,
	itemsKey: string,
	body: IDataObject = {},
	qs: IDataObject = {},
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	let offset = 0;
	const limit = 100;

	while (true) {
		const response = await wbpApiRequest.call(this, method, endpoint, body, {
			...qs,
			limit,
			offset,
		});

		const items = (response[itemsKey] as IDataObject[]) ?? [];
		results.push(...items);
		offset += limit;

		const pagination = response.pagination as IDataObject | undefined;
		if (!pagination?.hasMore) break;
	}

	return results;
}

// Stable across n8n's retry-on-fail (same execution, item and body), so a retried send is
// replayed by the API instead of sent twice.
// ponytail: the same body sent twice for the same item in one execution (a loop) is also
// deduped; pass your own Idempotency Key if you need both sends.
export function idempotencyKey(executionId: string, nodeName: string, itemIndex: number, body: unknown): string {
	return createHash('sha256')
		.update(`${executionId}|${nodeName}|${itemIndex}|${JSON.stringify(body)}`)
		.digest('hex');
}

// Mindlytics signs `${eventId}.${timestamp}.${rawBody}` with HMAC-SHA256; reject anything
// older or newer than 5 minutes.
export function verifySignature(
	secret: string,
	eventId: string,
	timestamp: string,
	rawBody: Buffer,
	signature: string,
	nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
	const ts = Number(timestamp);
	if (!secret || !eventId || !signature || !Number.isFinite(ts)) return false;
	if (Math.abs(nowSeconds - ts) > 300) return false;
	const expected =
		'sha256=' +
		createHmac('sha256', secret)
			.update(Buffer.concat([Buffer.from(`${eventId}.${timestamp}.`), rawBody]))
			.digest('hex');
	const a = Buffer.from(expected);
	const b = Buffer.from(signature);
	return a.length === b.length && timingSafeEqual(a, b);
}

// n8n's httpRequest only builds multipart from the form-data package, which a community node
// can't depend on, so build the body by hand.
export async function uploadMedia(
	this: IExecuteFunctions,
	itemIndex: number,
	binaryPropertyName: string,
): Promise<IDataObject> {
	const binary = this.helpers.assertBinaryData(itemIndex, binaryPropertyName);
	const buffer = await this.helpers.getBinaryDataBuffer(itemIndex, binaryPropertyName);
	const fileName = (binary.fileName ?? 'file').replace(/"/g, '');
	const boundary = `----mindlytics${randomBytes(12).toString('hex')}`;
	const body = Buffer.concat([
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
				`Content-Type: ${binary.mimeType || 'application/octet-stream'}\r\n\r\n`,
		),
		buffer,
		Buffer.from(`\r\n--${boundary}--\r\n`),
	]);
	return wbpApiRequest.call(this, 'POST', '/api/v1/media', body, {}, {
		'Content-Type': `multipart/form-data; boundary=${boundary}`,
	});
}

// Builds the `interactive` object for POST /conversations/{id}/messages and checks WhatsApp's
// limits up front, so users get a field-level error rather than a generic VALIDATION_ERROR.
// Throws a plain Error with the reason.
export function buildInteractive(
	type: string,
	input: {
		buttons?: Array<{ id: string; title: string }>;
		buttonText?: string;
		sections?: unknown;
		displayText?: string;
		url?: string;
		footer?: string;
	},
): IDataObject {
	const interactive: IDataObject = { type };
	if (input.footer) {
		if (input.footer.length > 60) throw new Error('Footer must be 60 characters or fewer');
		interactive.footer = input.footer;
	}

	if (type === 'button') {
		const buttons = input.buttons ?? [];
		if (buttons.length < 1 || buttons.length > 3) throw new Error('Add 1 to 3 buttons');
		for (const b of buttons) {
			if (!b.id) throw new Error('Every button needs an ID');
			if (b.id.length > 256) throw new Error(`Button ID "${b.id}" is longer than 256 characters`);
			if (!b.title) throw new Error(`Button "${b.id}" needs a title`);
			if (b.title.length > 20) throw new Error(`Button title "${b.title}" is longer than 20 characters`);
		}
		assertUnique(buttons.map((b) => b.id), 'Button');
		interactive.buttons = buttons.map((b) => ({ id: b.id, title: b.title }));
	} else if (type === 'list') {
		const buttonText = input.buttonText ?? '';
		if (!buttonText) throw new Error('List needs a Button Text');
		if (buttonText.length > 20) throw new Error('List Button Text must be 20 characters or fewer');
		let sections = input.sections;
		if (typeof sections === 'string') {
			sections = jsonParse(sections, { errorMessage: 'Sections must be valid JSON' });
		}
		if (!Array.isArray(sections) || sections.length < 1 || sections.length > 10) {
			throw new Error('Sections must be an array of 1 to 10 sections');
		}
		const rowIds: string[] = [];
		for (const s of sections as IDataObject[]) {
			if (typeof s.title === 'string' && s.title.length > 24) {
				throw new Error(`Section title "${s.title}" is longer than 24 characters`);
			}
			const rows = s.rows as IDataObject[] | undefined;
			if (!Array.isArray(rows) || rows.length < 1) throw new Error('Every section needs at least 1 row');
			for (const r of rows) {
				const id = String(r.id ?? '');
				const title = String(r.title ?? '');
				if (!id) throw new Error('Every row needs an ID');
				if (id.length > 200) throw new Error(`Row ID "${id}" is longer than 200 characters`);
				if (!title) throw new Error(`Row "${id}" needs a title`);
				if (title.length > 24) throw new Error(`Row title "${title}" is longer than 24 characters`);
				if (typeof r.description === 'string' && r.description.length > 72) {
					throw new Error(`Row "${id}" description is longer than 72 characters`);
				}
				rowIds.push(id);
			}
		}
		if (rowIds.length > 10) throw new Error(`A list can have at most 10 rows in total (got ${rowIds.length})`);
		assertUnique(rowIds, 'Row');
		interactive.buttonText = buttonText;
		interactive.sections = sections as IDataObject[];
	} else if (type === 'cta_url') {
		const displayText = input.displayText ?? '';
		if (!displayText) throw new Error('Link Button needs a Display Text');
		if (displayText.length > 20) throw new Error('Display Text must be 20 characters or fewer');
		if (!/^https?:\/\/\S+$/i.test(input.url ?? '')) throw new Error('URL must start with http:// or https://');
		interactive.displayText = displayText;
		interactive.url = input.url;
	} else {
		throw new Error(`Unknown interactive type "${type}"`);
	}

	return interactive;
}

function assertUnique(ids: string[], label: string): void {
	const seen = new Set<string>();
	for (const id of ids) {
		if (seen.has(id)) throw new Error(`${label} ID "${id}" is used more than once`);
		seen.add(id);
	}
}

// ─── Template needs (API 1.6.1: a template's `requires`, a send's `variables`) ──────────────

/** The resource mapper field that holds a media header's link; every other field id is a requires.variables key */
export const HEADER_MEDIA_FIELD = 'headerMediaUrl';

interface Requires {
	headerMedia?: { format?: string } | null;
	variables?: Array<{ key: string; label?: string; example?: string | null }>;
}

/** One field per need: the header file link, then each variable by its key */
export function fieldsFromRequires(requires: Requires | undefined) {
	const field = (id: string, displayName: string) => ({
		id, displayName, required: false, defaultMatch: false, display: true, type: 'string' as const, canBeUsedToMatch: false,
	});
	const fields = [];
	const format = requires?.headerMedia?.format;
	if (format) fields.push(field(HEADER_MEDIA_FIELD, `Header ${format.toLowerCase()} — https link`));
	for (const v of requires?.variables ?? []) {
		fields.push(field(v.key, `${v.label ?? v.key}${v.example ? ` (e.g. ${v.example})` : ''}`));
	}
	return fields;
}

/**
 * The send body's headerMediaUrl and variables: a filled field is a fixed value; a contact field mapping
 * (with its required fallback) takes over that key. Empty fields are left out, so the API names them as missing.
 */
export function templateVariables(
	values: Record<string, unknown> | null | undefined,
	mappings: Array<{ variableKey?: unknown; contactField?: unknown; fallbackValue?: unknown }> = [],
): { headerMediaUrl?: string; variables?: Record<string, IDataObject> } {
	const out: { headerMediaUrl?: string; variables?: Record<string, IDataObject> } = {};
	const variables: Record<string, IDataObject> = {};
	for (const [key, raw] of Object.entries(values ?? {})) {
		const value = raw === null || raw === undefined ? '' : String(raw).trim();
		if (!value) continue;
		if (key === HEADER_MEDIA_FIELD) out.headerMediaUrl = value;
		else variables[key] = { value };
	}
	for (const m of mappings) {
		const key = String(m.variableKey ?? '').trim();
		if (!key) continue;
		variables[key] = { contactField: String(m.contactField ?? '').trim(), fallback: String(m.fallbackValue ?? '').trim() };
	}
	if (Object.keys(variables).length) out.variables = variables;
	return out;
}

/** The campaign audience filter (API audience.filter) from the node's Audience fields */
export function buildAudienceFilter(raw: IDataObject): IDataObject {
	const list = (v: unknown) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
	let filter: IDataObject = {};
	if (raw.filterJson) {
		const parsed = typeof raw.filterJson === 'string' ? JSON.parse(raw.filterJson || '{}') : raw.filterJson;
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) filter = { ...(parsed as IDataObject) };
	}
	const names = list(raw.tagNames);
	if (names.length) filter.tags = { names, match: (raw.tagMatch as string) || 'any' };
	const conditions = ((raw.fieldConditions as IDataObject | undefined)?.conditions ?? []) as IDataObject[];
	const fields = conditions.map((c) => {
		const op = String(c.op ?? 'any');
		const key = String(c.key ?? '').trim();
		if (op === 'any' || op === 'none') return { key, op, values: list(c.values) };
		if (op === 'after' || op === 'before') return { key, op, date: String(c.date ?? '').trim() };
		return { key, op };
	});
	if (fields.length) filter.fields = fields;
	return filter;
}
