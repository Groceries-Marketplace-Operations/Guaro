import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { encrypt } from '../src/common/crypto.util';
import { DidiOrderForwardingProcessor } from '../src/didi-order-webhooks/didi-order-forwarding.processor';
import { normalizeForwardingSettings } from '../src/didi-order-webhooks/didi-order-forwarding-settings.util';
import { UpdateOrderWebhookForwardingDto } from '../src/applications/dto/update-order-webhook-forwarding.dto';

const KEY = '24'.repeat(32);
const BODY = Buffer.from('{ "type": "orderNew", "data": {"order_id":5764708432502392639} }\n');

test('settings preserve legacy defaults, explicit OFF and reject invalid scalar types', () => {
  assert.deepEqual(normalizeForwardingSettings({}), { timeoutSeconds: 5, retryOnNoResponse: true });
  assert.deepEqual(normalizeForwardingSettings({}, { timeoutSeconds: 30, retryOnNoResponse: false }),
    { timeoutSeconds: 30, retryOnNoResponse: false });
  for (const timeoutSeconds of [0, 301, 1.5, '5', null, [], {}]) {
    assert.throws(() => normalizeForwardingSettings({ timeoutSeconds }), /integer/);
    assert.ok(validateSync(plainToInstance(UpdateOrderWebhookForwardingDto, { enabled: true, timeoutSeconds })).length);
  }
  for (const retryOnNoResponse of ['false', null, 0, [], {}]) {
    assert.throws(() => normalizeForwardingSettings({ retryOnNoResponse }), /boolean/);
    assert.ok(validateSync(plainToInstance(UpdateOrderWebhookForwardingDto, { enabled: true, retryOnNoResponse })).length);
  }
});

function subject(port: number, retryOnNoResponse: boolean) {
  const state: any = {
    id: 'delivery-fixed-id', status: 'queued', eventType: 'orderNew', targetRevision: 1,
    urlEncrypted: encrypt(`http://127.0.0.1:${port}/hook`, KEY), hostname: '127.0.0.1',
    payloadEncrypted: encrypt(BODY.toString('base64'), KEY), startedAt: null, attempts: 0, errorMessage: null,
    target: { enabled: true, revision: 1, timeoutSeconds: 1, retryOnNoResponse },
  };
  const updates: any[] = [];
  const processor = new DidiOrderForwardingProcessor({ didiOrderWebhookForwardDelivery: {
    findUnique: async () => ({ ...state, target: { ...state.target } }),
    update: async ({ data }: any) => { updates.push(data); Object.assign(state, data); return state; },
  } } as never, { getOrThrow: () => KEY, get: () => 'test' } as never);
  const run = (attemptsMade = 0) => processor.process({ data: { deliveryId: state.id }, attemptsMade, opts: { attempts: 3 } } as never);
  return { state, updates, processor, run };
}

test('a timeout with retries OFF is unconfirmed and never sends a second request', async () => {
  let requests = 0;
  const server = createServer(request => { requests++; request.resume(); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const app = subject((server.address() as AddressInfo).port, false);
  try {
    await app.run();
    assert.equal(app.state.status, 'unconfirmed');
    assert.equal(app.state.attempts, 1);
    assert.equal(app.state.payloadEncrypted, null);
    assert.match(app.state.errorMessage, /timed out; automatic resend is disabled/);
    await app.run(1);
    assert.equal(requests, 1);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('an interrupted connection with retries OFF is also unconfirmed', async () => {
  const server = createServer(request => request.socket.destroy());
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const app = subject((server.address() as AddressInfo).port, false);
  try { await app.run(); assert.equal(app.state.status, 'unconfirmed'); assert.match(app.state.errorMessage, /request failed/); }
  finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('legacy retries ON retry timeout with the same exact body and delivery ID', async () => {
  const bodies: Buffer[] = [];
  const ids: unknown[] = [];
  let requests = 0;
  const server = createServer((request, response) => {
    const index = requests++;
    ids.push(request.headers['x-guaro-delivery-id']);
    const chunks: Buffer[] = [];
    request.on('data', c => chunks.push(Buffer.from(c)));
    request.on('end', () => { bodies.push(Buffer.concat(chunks)); if (index > 0) { response.writeHead(200); response.end(); } });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const app = subject((server.address() as AddressInfo).port, true);
  try {
    await assert.rejects(app.run(), /timed out/);
    assert.equal(app.state.status, 'queued');
    await app.run(1);
    assert.equal(app.state.status, 'delivered');
    assert.equal(app.state.attempts, 2);
    assert.deepEqual(ids, ['delivery-fixed-id', 'delivery-fixed-id']);
    assert.deepEqual(bodies, [BODY, BODY]);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('switching OFF prevents an already queued ambiguous retry and recovered in-flight send', async () => {
  for (const status of ['queued', 'processing']) {
    const app = subject(9, false);
    app.state.status = status; app.state.attempts = 1;
    app.state.errorMessage = 'Forwarding request timed out';
    let sent = false;
    (app.processor as any).send = async () => { sent = true; return 200; };
    await app.run(1);
    assert.equal(sent, false); assert.equal(app.state.status, 'unconfirmed'); assert.equal(app.state.attempts, 1);
  }
});

test('HTTP 503 remains retryable when only no-response retries are disabled', async () => {
  const app = subject(9, false);
  (app.processor as any).send = async () => 503;
  await assert.rejects(app.run(), /HTTP 503/);
  assert.equal(app.state.status, 'queued'); assert.equal(app.state.httpStatus, 503);
});

test('policy changes are read for each delivery without restarting the worker', async () => {
  const app = subject(9, true);
  const timeouts: number[] = [];
  (app.processor as any).send = async (...args: any[]) => { timeouts.push(args[4]); return 200; };
  app.state.target.timeoutSeconds = 5;
  await app.run();
  Object.assign(app.state, { status: 'queued', attempts: 0, payloadEncrypted: encrypt(BODY.toString('base64'), KEY) });
  app.state.target.timeoutSeconds = 30;
  await app.run();
  assert.deepEqual(timeouts, [5000, 30000]);
});
