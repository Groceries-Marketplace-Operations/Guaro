import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { AccountRole } from '@prisma/client';
import { CatalogHealthService } from '../src/catalog/health/catalog-health.service';
import { CatalogHealthController } from '../src/catalog/health/catalog-health.controller';
import { AuditCatalogDto, SetLiteLlmKeyDto } from '../src/catalog/health/catalog-health.dto';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { PermissionAccessService } from '../src/access-control/permission-access.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { decrypt } from '../src/common/crypto.util';

const first = 'test-' + randomBytes(16).toString('hex');
const second = 'test-' + randomBytes(16).toString('hex');
const locations = ['Bebidas > Café', 'Despensa > Azúcar'];
const batch: AuditCatalogDto = {
  stage: 'classify', locations,
  products: [{ k: 1, producto: 'Café', actual: locations[1] }],
};
function setup() {
  const encryptionKey = randomBytes(32).toString('hex');
  let encryptedKey = '';
  const prisma = {
    account: { findFirst: async ({ where }: any) =>
      where.id === 'admin' && where.roles.has === AccountRole.super_admin && where.deletedAt === null ? { id: 'admin' } : null },
    catalogHealthCredential: {
      findUnique: async ({ select }: any) => !encryptedKey ? null : (select.encryptedKey ? { encryptedKey } : { id: 1 }),
      upsert: async ({ create, update, select }: any) => {
        assert.equal(!!select.encryptedKey, false);
        encryptedKey = (encryptedKey ? update : create).encryptedKey;
        return { updatedAt: new Date(), updatedBy: { name: 'Test' } };
      },
      deleteMany: async () => { encryptedKey = ''; },
    },
  };
  const config = new ConfigService({ CATALOG_HEALTH_ENCRYPTION_KEY: encryptionKey, NODE_ENV: 'production' });
  const service = new CatalogHealthService(prisma as unknown as PrismaService, config);
  return { service, stored: () => encryptedKey, encryptionKey };
}

test('only super_admin can manage the credential, even when settings permission is delegated', async () => {
  const permissionService = { can: async () => true } as unknown as PermissionAccessService;
  const guard = new RolesGuard(new Reflector(), permissionService);
  const allowed = (name: keyof CatalogHealthController, roles: AccountRole[]) => guard.canActivate({
    getClass: () => CatalogHealthController, getHandler: () => CatalogHealthController.prototype[name],
    switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
  } as unknown as ExecutionContext);
  for (const op of ['settings', 'save', 'remove', 'test'] as const) {
    assert.equal(await allowed(op, [AccountRole.admin]), false);
    assert.equal(await allowed(op, [AccountRole.user]), false);
    assert.equal(await allowed(op, [AccountRole.super_admin]), true);
  }
  assert.equal(await allowed('audit', [AccountRole.user]), true);
  const { service } = setup();
  await assert.rejects(service.requireSuperAdmin('revoked'), { status: 403 });
  await service.requireSuperAdmin('admin');
  assert.equal(await allowed('templates', [AccountRole.user]), true);
  const privateGuard = new RolesGuard(new Reflector(), { can: async () => false } as unknown as PermissionAccessService);
  assert.equal(await privateGuard.canActivate({
    getClass: () => CatalogHealthController, getHandler: () => CatalogHealthController.prototype.templates,
    switchToHttp: () => ({ getRequest: () => ({ user: { roles: [AccountRole.user] } }) }),
  } as unknown as ExecutionContext), false);
  await service.save(first, 'admin');
  const templates = service.localTemplates(locations);
  assert.deepEqual(Object.keys(templates).sort(), ['first','model','schema','second']);
  assert(!JSON.stringify(templates).includes(first));
});

test('validate keys and disallow custom prompts, endpoint, model, product IDs and credentials on audits', async () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const validate = (value: unknown, metatype: typeof SetLiteLlmKeyDto | typeof AuditCatalogDto) =>
    pipe.transform(value, { type: 'body', metatype });
  for (const apiKey of ['', '  ', 'Bearer abc', 'abc\ndef', 17, null]) {
    await assert.rejects(validate({ apiKey }, SetLiteLlmKeyDto), { status: 400 });
  }
  assert.equal((await validate({ apiKey: '  ' + first + ' ' }, SetLiteLlmKeyDto)).apiKey, first);
  for (const extra of [{ model: 'other' }, { apiKey: first }, { url: 'dummy' }, { messages: [] },
    { products: [{ ...batch.products[0], ID: '0123' }] }, { products: Array(101).fill(batch.products[0]) }]) {
    await assert.rejects(validate({ ...batch, ...extra }, AuditCatalogDto), { status: 400 });
  }
  assert.equal((await validate(batch, AuditCatalogDto)).products[0].producto, 'Café');
});

test('write-only key, rotation without restart, fixed model and audit payload, removal', async t => {
  const { service, stored, encryptionKey } = setup();
  await assert.rejects(service.test(), { status: 409 });
  const saved = await service.save(first, 'admin');
  assert(saved.configured);
  assert(!stored().includes(first));
  assert.equal(decrypt(stored(), encryptionKey), first);
  for (const status of [saved, await service.settings(), await service.status()]) {
    assert(!JSON.stringify(status).includes(first));
    assert(!JSON.stringify(status).includes(stored()));
  }
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(new Headers(init.headers).get('Authorization') ?? '');
    assert.equal(init.redirect, 'error');
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'gpt-5.4-mini' }] });
    assert.equal(url, 'https://llm-proxy.intra.didiglobal.com/v1/chat/completions');
    const req = JSON.parse(String(init.body));
    assert.equal(req.model, 'gpt-5.4-mini');
    assert.deepEqual(req.response_format.json_schema.schema.properties.resultados.items.properties.ubicacion.enum, locations);
    assert(!JSON.stringify(req).includes(second));
    const results = [{ k: 1, ubicacion: locations[0], confianza: 96, motivo: 'Café', ignored: second },
      { k: 2, ubicacion: locations[0], confianza: 96, motivo: 'extra' }];
    return Response.json({ choices: [{ message: { content: JSON.stringify({ resultados: results }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 6 } });
  });
  assert.equal((await service.test()).available, true);
  await service.save(second, 'admin');
  assert.equal(decrypt(stored(), encryptionKey), second);
  const result = await service.audit(batch);
  assert.equal(result.results.length, 1);
  assert.equal(result.input, 10);
  assert(!JSON.stringify(result).includes(second));
  await service.audit({ ...batch, stage: 'verify', products: [{ ...batch.products[0], propuesta: locations[0], motivo: 'Café' }] });
  assert.deepEqual(calls, ['Bearer ' + first, 'Bearer ' + second, 'Bearer ' + second]);
  assert.equal((await service.remove()).configured, false);
  await assert.rejects(service.audit(batch), { status: 409 });
});

test('sanitize failures and never propagate upstream auth errors as an expired Tequila session', async t => {
  const { service } = setup();
  await service.save(first, 'admin');
  for (const status of [401, 403, 429, 503, 0]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => {
      if (status === 0) throw new Error(first);
      return new Response(first, { status });
    });
    await assert.rejects(service.test(), (err: any) => {
      assert.equal(err.status, 422);
      assert(!JSON.stringify(err).includes(first));
      return true;
    });
    mock.mock.restore();
  }
});
