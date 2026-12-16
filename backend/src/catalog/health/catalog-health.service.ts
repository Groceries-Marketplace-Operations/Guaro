import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountRole } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decrypt, encrypt } from '../../common/crypto.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditCatalogDto } from './catalog-health.dto';
import { esquema, sistema1, sistema2 } from './prompts';

const baseUrl = 'https://llm-proxy.intra.didiglobal.com/v1';
const model = 'gpt-5.4-mini';
const singleton = { id: 1 };
const metadata = { updatedAt: true, updatedBy: { select: { name: true } } } as const;
const rules = readFileSync(join(__dirname, 'reglas.md'), 'utf8')
  .split(/\r?\n/).filter(line => line.trim().startsWith('-')).join('\n');

interface Choice { k: number; ubicacion: string; motivo: string; confianza: number }
type ModelReply = {
  data?: { id?: string }[];
  choices?: { message?: { content?: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

@Injectable()
export class CatalogHealthService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  // RolesGuard checks the signed session. Recheck the current role in case access was revoked.
  async requireSuperAdmin(id: string) {
    if (!id) throw new ForbiddenException();
    const user = await this.prisma.account.findFirst({
      where: { id, deletedAt: null, roles: { has: AccountRole.super_admin } }, select: { id: true },
    });
    if (!user) throw new ForbiddenException();
  }

  private storageKey() {
    const key = this.config.get<string>('CATALOG_HEALTH_ENCRYPTION_KEY')
      || this.config.get<string>('APP_SECRET_ENCRYPTION_KEY');
    if (!key || !/^[0-9a-f]{64}$/i.test(key) || /^0+$/.test(key)) {
      throw new ConflictException('El servidor requiere una clave de cifrado válida para guardar la credencial.');
    }
    return key;
  }

  async status() {
    const entry = await this.prisma.catalogHealthCredential.findUnique({ where: singleton, select: { id: true } });
    return { configured: !!entry, model };
  }

  async settings() {
    const entry = await this.prisma.catalogHealthCredential.findUnique({ where: singleton, select: metadata });
    return { configured: !!entry, model, updatedAt: entry?.updatedAt ?? null, updatedBy: entry?.updatedBy?.name ?? null };
  }

  async save(apiKey: string, updatedById: string) {
    const data = { encryptedKey: encrypt(apiKey, this.storageKey()), updatedById };
    const entry = await this.prisma.catalogHealthCredential.upsert({
      where: singleton, create: { ...singleton, ...data }, update: data, select: metadata,
    });
    return { configured: true, model, updatedAt: entry.updatedAt, updatedBy: entry.updatedBy?.name ?? null };
  }

  async remove() {
    await this.prisma.catalogHealthCredential.deleteMany({ where: singleton });
    return { configured: false, model, updatedAt: null, updatedBy: null };
  }

  private async readKey() {
    const entry = await this.prisma.catalogHealthCredential.findUnique({
      where: singleton, select: { encryptedKey: true },
    });
    if (!entry) throw new ConflictException('Un superadministrador debe configurar LiteLLM en Ajustes.');
    const key = this.storageKey();
    try { return decrypt(entry.encryptedKey, key); }
    catch { throw new ConflictException('No se pudo descifrar la credencial. Revisa el cifrado o reemplaza la clave.'); }
  }

  // Never return credentials, request headers, arbitrary upstream text or raw network exceptions.
  private async request(body?: object, cancel?: AbortSignal): Promise<ModelReply> {
    const token = await this.readKey();
    const timeout = AbortSignal.timeout(body ? 120000 : 12000);
    const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetch(baseUrl + (body ? '/chat/completions' : '/models'), {
        method: body ? 'POST' : 'GET', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      if (cancel?.aborted) throw new BadRequestException('Auditoría cancelada.');
      throw new UnprocessableEntityException('El servidor de Tequila no pudo conectar con LiteLLM. Revisa el acceso del servidor a la red interna.');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if ([401, 403].includes(response.status)) {
        throw new UnprocessableEntityException('LiteLLM rechazó la clave o el acceso al modelo. Revisa la configuración.');
      }
      if (response.status === 429 || response.status >= 500 || response.status === 408) {
        throw new UnprocessableEntityException({ message: 'LiteLLM no está disponible temporalmente.', retryable: true });
      }
      throw new UnprocessableEntityException('LiteLLM rechazó la solicitud. Revisa el modelo y las categorías.');
    }
    try {
      const data = await response.json();
      if (data && typeof data === 'object') return data as ModelReply;
    } catch { /* use a safe error instead of including model output */ }
    throw new UnprocessableEntityException('La respuesta de LiteLLM no se pudo leer.');
  }

  async test() {
    const response = await this.request();
    if (!Array.isArray(response.data)) throw new UnprocessableEntityException('LiteLLM no devolvió la lista de modelos.');
    return { available: response.data.some(info => info?.id === model), model };
  }

  // The browser supplies its own key to LiteLLM. This method only formats category rules.
  localTemplates(locations: string[]) {
    return { model, first: sistema1(locations, rules), second: sistema2(locations, rules), schema: esquema(locations) };
  }

  async audit({ products, locations, stage }: AuditCatalogDto, cancel?: AbortSignal) {
    const verify = stage === 'verify';
    const valid = new Set(locations);
    const keys = new Set(products.map(p => p.k));
    if (keys.size !== products.length || !keys.size || products.length > (verify ? 50 : 100)
        || products.some(p => !p.k || (verify ? !p.propuesta || !valid.has(p.propuesta)
          : p.propuesta !== undefined || p.motivo !== undefined))) {
      throw new BadRequestException('Lote de productos inválido.');
    }
    const response = await this.request({
      model, response_format: esquema(locations), reasoning_effort: verify ? 'medium' : 'low',
      messages: [
        { role: 'system', content: (verify ? sistema2 : sistema1)(locations, rules) },
        { role: 'user', content: JSON.stringify(products) },
      ],
    }, cancel);
    let rows: Choice[] = [];
    try {
      const content = JSON.parse(response.choices?.[0]?.message?.content ?? '{}');
      if (Array.isArray(content?.resultados)) rows = content.resultados;
    } catch { /* The client retries only unresolved products. */ }
    const results = rows.filter(row => row && keys.has(row.k) && valid.has(row.ubicacion)
      && Number.isInteger(row.confianza) && typeof row.motivo === 'string')
      .map(({ k, ubicacion, confianza, motivo }) => ({ k, ubicacion, confianza, motivo }));
    const input = Number(response.usage?.prompt_tokens) || 0;
    const output = Number(response.usage?.completion_tokens) || 0;
    return { results, input, output };
  }
}
