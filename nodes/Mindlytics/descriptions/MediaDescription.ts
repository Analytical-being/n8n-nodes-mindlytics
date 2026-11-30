import { INodeProperties } from 'n8n-workflow';

export const MediaOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['media'] } },
		options: [
			{
				name: 'Upload',
				value: 'upload',
				description: 'Upload a file (up to 16 MB) to send in a conversation reply',
				action: 'Upload a file',
			},
		],
		default: 'upload',
	},
];

export const MediaFields: INodeProperties[] = [
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		description: 'Name of the binary field that holds the file: images, video, audio, PDF or Office documents',
		displayOptions: { show: { resource: ['media'], operation: ['upload'] } },
	},
];
