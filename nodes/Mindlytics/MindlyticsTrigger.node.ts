import {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';

import { errorCode, verifySignature, wbpApiRequest } from './GenericFunctions';

const ALL_EVENTS = '*';

export class MindlyticsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Mindlytics Trigger',
		name: 'mindlyticsTrigger',
		icon: { light: 'file:mindlytics.svg', dark: 'file:mindlytics.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when something happens in Mindlytics WhatsApp',
		defaults: { name: 'Mindlytics Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'whatsappBusinessPlatformApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'Webhooks need the Dominate plan or above and an API key with the webhooks:write scope. n8n must be reachable on a public https URL.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Event Names or IDs',
				name: 'events',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getEvents' },
				required: true,
				default: [],
				description:
					'Events that start the workflow. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Include Test Events',
						name: 'includeTestEvents',
						type: 'boolean',
						default: false,
						description:
							'Whether webhook.test events (from "Send test" in Mindlytics) run the active workflow. They always come through while listening for a test event in the editor.',
					},
					{
						displayName: 'Verify Signature',
						name: 'verifySignature',
						type: 'boolean',
						default: true,
						description:
							'Whether to reject requests that are not signed by Mindlytics. Turn off only to debug.',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getEvents(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const data = await wbpApiRequest.call(this, 'GET', '/api/v1/webhooks/events');
				const events = (data.events ?? []) as IDataObject[];
				return [
					{ name: 'All Events', value: ALL_EVENTS, description: 'Every event, including ones added later' },
					...events.map((e) => ({
						name: e.type as string,
						value: e.type as string,
						description: `${e.group}: ${e.description}`,
					})),
				];
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (!staticData.webhookId) return false;

				let webhook: IDataObject;
				try {
					webhook = await wbpApiRequest.call(this, 'GET', `/api/v1/webhooks/${staticData.webhookId}`);
				} catch (error) {
					if (errorCode(error) === 'WEBHOOK_NOT_FOUND') {
						delete staticData.webhookId;
						delete staticData.secret;
						return false;
					}
					throw new NodeApiError(this.getNode(), error as JsonObject);
				}

				// Bring the existing webhook in line with this node (URL, events, turned on).
				const url = this.getNodeWebhookUrl('default') as string;
				const events = desiredEvents.call(this);
				// The API stores "all events" ([]) as ["*"].
				const current = ((webhook.events ?? []) as string[]).filter((e) => e !== ALL_EVENTS).sort();
				if (webhook.url !== url || current.join() !== events.join() || webhook.status !== 'active') {
					await wbpApiRequest.call(this, 'PATCH', `/api/v1/webhooks/${staticData.webhookId}`, {
						url,
						events,
						active: true,
					});
				}

				// Secret lost (e.g. static data cleared): rotate to get a new one.
				if (!staticData.secret) {
					const rotated = await wbpApiRequest.call(this, 'POST', `/api/v1/webhooks/${staticData.webhookId}/secret`);
					staticData.secret = rotated.secret;
				}
				return true;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				if (!url.startsWith('https://')) {
					throw new NodeOperationError(
						this.getNode(),
						`Mindlytics can only send events to a public https URL, and this n8n webhook URL is ${url}`,
						{
							description:
								'Set WEBHOOK_URL on your n8n instance to its public https address. For local testing, use a tunnel (e.g. n8n start --tunnel or ngrok).',
						},
					);
				}

				const name = `n8n: ${this.getWorkflow().name ?? this.getWorkflow().id}`.slice(0, 100);
				const webhook = await wbpApiRequest.call(this, 'POST', '/api/v1/webhooks', {
					name,
					url,
					events: desiredEvents.call(this),
				});

				const staticData = this.getWorkflowStaticData('node');
				staticData.webhookId = webhook.id;
				staticData.secret = webhook.secret; // returned only once
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (staticData.webhookId) {
					try {
						await wbpApiRequest.call(this, 'DELETE', `/api/v1/webhooks/${staticData.webhookId}`);
					} catch (error) {
						// Already gone counts as deleted; surface anything else so the webhook isn't silently left behind.
						if (errorCode(error) !== 'WEBHOOK_NOT_FOUND') throw new NodeApiError(this.getNode(), error as JsonObject);
					}
				}
				delete staticData.webhookId;
				delete staticData.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const headers = this.getHeaderData() as IDataObject;
		const body = this.getBodyData() as IDataObject;
		const options = this.getNodeParameter('options', {}) as IDataObject;

		if (options.verifySignature !== false) {
			const { secret } = this.getWorkflowStaticData('node');
			const valid = verifySignature(
				String(secret ?? ''),
				String(headers['x-mindlytics-event-id'] ?? ''),
				String(headers['x-mindlytics-timestamp'] ?? ''),
				this.getRequestObject().rawBody ?? Buffer.alloc(0),
				String(headers['x-mindlytics-signature'] ?? ''),
			);
			if (!valid) {
				this.getResponseObject().status(401).json({ error: 'Invalid or expired signature' });
				return { noWebhookResponse: true };
			}
		}

		// Acknowledge without running the workflow.
		if (body.type === 'webhook.test' && !options.includeTestEvents && this.getMode() !== 'manual') {
			return { webhookResponse: 'ok' };
		}

		return {
			workflowData: [
				this.helpers.returnJsonArray({ ...body, deliveryId: headers['x-mindlytics-delivery-id'] }),
			],
		};
	}
}

function desiredEvents(this: IHookFunctions): string[] {
	const events = this.getNodeParameter('events', []) as string[];
	return events.includes(ALL_EVENTS) ? [] : events.slice().sort();
}
