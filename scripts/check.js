// Self-check for the logic that must not break: webhook signatures, interactive limits,
// idempotency keys. Run after a build: npm run check
const assert = require('assert');
const crypto = require('crypto');
const { verifySignature, buildInteractive, idempotencyKey, fieldsFromRequires, templateVariables, buildAudienceFilter } = require('../dist/nodes/Mindlytics/GenericFunctions');

// ── verifySignature (vector built the way the Mindlytics docs describe)
const secret = 'whsec_test';
const eventId = 'evt_4c1b9e0a7d2f4e8b9a6c5d3e2f1a0b9c';
const now = 1764500000;
const ts = String(now);
const raw = Buffer.from('{"id":"evt_4c1b","type":"message.received","data":{"text":"héllo"}}');
const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(`${eventId}.${ts}.${raw}`).digest('hex');

assert.strictEqual(verifySignature(secret, eventId, ts, raw, sig, now), true, 'valid signature');
assert.strictEqual(verifySignature(secret, eventId, ts, Buffer.from(raw + ' '), sig, now), false, 'tampered body');
assert.strictEqual(verifySignature('whsec_other', eventId, ts, raw, sig, now), false, 'wrong secret');
assert.strictEqual(verifySignature(secret, 'evt_other', ts, raw, sig, now), false, 'wrong event id');
assert.strictEqual(verifySignature(secret, eventId, ts, raw, sig, now + 301), false, 'stale timestamp');
assert.strictEqual(verifySignature(secret, eventId, ts, raw, sig, now - 301), false, 'future timestamp');
assert.strictEqual(verifySignature(secret, eventId, ts, raw, sig.slice(0, -2), now), false, 'short signature');
assert.strictEqual(verifySignature('', eventId, ts, raw, sig, now), false, 'no secret stored');
assert.strictEqual(verifySignature(secret, eventId, 'abc', raw, sig, now), false, 'bad timestamp');

// ── buildInteractive
const throws = (fn, re) => assert.throws(fn, re);
const btn = (id, title) => ({ id, title });

assert.deepStrictEqual(buildInteractive('button', { buttons: [btn('m', 'M'), btn('l', 'L')], footer: 'f' }), {
	type: 'button',
	footer: 'f',
	buttons: [btn('m', 'M'), btn('l', 'L')],
});
throws(() => buildInteractive('button', { buttons: [] }), /1 to 3/);
throws(() => buildInteractive('button', { buttons: [btn('a', 'A'), btn('b', 'B'), btn('c', 'C'), btn('d', 'D')] }), /1 to 3/);
throws(() => buildInteractive('button', { buttons: [btn('a', 'A'), btn('a', 'B')] }), /more than once/);
throws(() => buildInteractive('button', { buttons: [btn('a', 'x'.repeat(21))] }), /20 characters/);
throws(() => buildInteractive('button', { buttons: [btn('a', 'A')], footer: 'x'.repeat(61) }), /60/);

const rows = (n, p = 'r') => Array.from({ length: n }, (_, k) => ({ id: `${p}${k}`, title: `Row ${k}` }));
const list = buildInteractive('list', { buttonText: 'Pick', sections: JSON.stringify([{ title: 'A', rows: rows(4) }, { rows: rows(6, 's') }]) });
assert.strictEqual(list.sections.length, 2, 'list from JSON string');
throws(() => buildInteractive('list', { buttonText: 'Pick', sections: [{ rows: rows(6) }, { rows: rows(5, 's') }] }), /at most 10 rows/);
throws(() => buildInteractive('list', { buttonText: 'Pick', sections: [{ rows: rows(2) }, { rows: rows(2) }] }), /more than once/);
throws(() => buildInteractive('list', { buttonText: 'Pick', sections: '[nope' }), /valid JSON/);
throws(() => buildInteractive('list', { buttonText: 'Pick', sections: [] }), /1 to 10 sections/);
throws(() => buildInteractive('list', { buttonText: '', sections: [{ rows: rows(1) }] }), /Button Text/);
throws(() => buildInteractive('list', { buttonText: 'Pick', sections: [{ rows: [{ id: 'a', title: 'A', description: 'x'.repeat(73) }] }] }), /72/);

assert.deepStrictEqual(buildInteractive('cta_url', { displayText: 'Track', url: 'https://x.in/t/1' }), {
	type: 'cta_url',
	displayText: 'Track',
	url: 'https://x.in/t/1',
});
throws(() => buildInteractive('cta_url', { displayText: 'Track', url: 'x.in' }), /http/);
throws(() => buildInteractive('carousel', {}), /Unknown/);

// ── idempotencyKey: same inputs → same key (retry-safe); any change → new key
const k = idempotencyKey('exec1', 'Send', 0, { a: 1 });
assert.strictEqual(k, idempotencyKey('exec1', 'Send', 0, { a: 1 }));
assert.notStrictEqual(k, idempotencyKey('exec2', 'Send', 0, { a: 1 }));
assert.notStrictEqual(k, idempotencyKey('exec1', 'Send', 1, { a: 1 }));
assert.notStrictEqual(k, idempotencyKey('exec1', 'Send', 0, { a: 2 }));
assert.ok(k.length <= 255);

// ── template needs: fields from requires; fixed values, contact fields with fallbacks, the header link
const fields = fieldsFromRequires({ headerMedia: { format: 'IMAGE' }, variables: [{ key: 'param_1', label: 'Body {{1}}', example: 'Asha' }, { key: 'button_0_url_1', label: 'Button "Track" URL', example: null }] });
assert.deepStrictEqual(fields.map((f) => [f.id, f.displayName]), [['headerMediaUrl', 'Header image — https link'], ['param_1', 'Body {{1}} (e.g. Asha)'], ['button_0_url_1', 'Button "Track" URL']]);
assert.deepStrictEqual(fieldsFromRequires(undefined), []);
assert.deepStrictEqual(
	templateVariables({ headerMediaUrl: ' https://cdn.shop.in/a.jpg ', param_1: 'Diwali', param_2: '', param_3: null }, [{ variableKey: 'param_2', contactField: 'customField.city', fallbackValue: 'your city' }]),
	{ headerMediaUrl: 'https://cdn.shop.in/a.jpg', variables: { param_1: { value: 'Diwali' }, param_2: { contactField: 'customField.city', fallback: 'your city' } } },
);
assert.deepStrictEqual(templateVariables({ param_1: 'x' }, [{ variableKey: 'param_1', contactField: 'name', fallbackValue: 'there' }]).variables, { param_1: { contactField: 'name', fallback: 'there' } });
assert.deepStrictEqual(templateVariables(null), {});

// ── campaign audience filter from the node's fields
assert.deepStrictEqual(buildAudienceFilter({}), {});
assert.deepStrictEqual(
	buildAudienceFilter({ tagNames: 'vip, diwali ', tagMatch: 'all', fieldConditions: { conditions: [{ key: 'city', op: 'any', values: 'SURENDRANAGAR, SURENDRANAGR' }, { key: 'dob', op: 'after', date: '2000-01-01' }, { key: 'email2', op: 'set' }] }, filterJson: '{"orders":{"min":1}}' }),
	{ orders: { min: 1 }, tags: { names: ['vip', 'diwali'], match: 'all' }, fields: [{ key: 'city', op: 'any', values: ['SURENDRANAGAR', 'SURENDRANAGR'] }, { key: 'dob', op: 'after', date: '2000-01-01' }, { key: 'email2', op: 'set' }] },
);

console.log('check: all assertions passed');
