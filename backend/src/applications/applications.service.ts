import { normalizeForwardingSettings } from '../didi-order-webhooks/didi-order-forwarding-settings.util';
import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Country, DidiOrderWebhookProfitMode, Prisma } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt, encrypt } from '../common/crypto.util';
import { CreateApplicationDto } from './dto/create-application.dto';
import { UpdateApplicationDto } from './dto/update-application.dto';
import { UpdateOrderWebhookSettingsDto } from './dto/update-order-webhook-settings.dto';
import { UpdateOrderWebhookFinanceDto } from './dto/update-order-webhook-finance.dto';
import { UpdateOrderWebhookForwardingDto } from './dto/update-order-webhook-forwarding.dto';
import {
  ForwardingUrlError,
  validateForwardingUrl,
} from '../didi-order-webhooks/didi-order-forwarding-url.util';

const SELECT_SAFE = {
  id: true, appId: true, appName: true, country: true, didiBindingEnvironment: true,
  createdById: true, createdAt: true, updatedAt: true, deletedAt: true,
  // appSecret and orderWebhookToken* are intentionally excluded.
};

const ORDER_WEBHOOK_SELECT = {
  id: true,
  appName: true,
  deletedAt: true,
  orderWebhookTokenEncrypted: true,
  orderWebhookTokenHash: true,
  orderWebhookCreatedAt: true,
  orderWebhookRotatedAt: true,
  orderWebhookDisabledAt: true,
  orderWebhookAutoAccept: true,
  orderWebhookSecondConfirmation: true,
  orderWebhookSecondDelaySeconds: true,
  country: true,
  orderWebhookProfitMode: true,
  orderWebhookProfitValue: true,
  orderWebhookNativeToMxn: true,
  orderWebhookMxnPerUsd: true,
} as const;

@Injectable()
export class ApplicationsService {
  private readonly encKey: string;
  private readonly frontendUrl: string;
  private readonly production: boolean;

  constructor(private prisma: PrismaService, config: ConfigService) {
    this.encKey = config.getOrThrow('APP_SECRET_ENCRYPTION_KEY');
    this.frontendUrl = config.get<string>('FRONTEND_URL', 'http://localhost:5173/tequila').replace(/\/+$/, '');
    this.production = config.get<string>('NODE_ENV') === 'production';
  }

  async findAll(filters: { page?: number; limit?: number; q?: string; country?: Country } = {}) {
    const { page = 1, limit = 25, q, country } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.ApplicationWhereInput = { deletedAt: null };
    if (country) where.country = country;
    if (q) where.OR = [
      { appName: { contains: q, mode: 'insensitive' } },
      { appId:   { contains: q, mode: 'insensitive' } },
    ];

    const [data, total] = await Promise.all([
      this.prisma.application.findMany({ where, select: SELECT_SAFE, orderBy: { appName: 'asc' }, skip, take: limit }),
      this.prisma.application.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  async findOne(id: string) {
    const app = await this.prisma.application.findUnique({ where: { id }, select: SELECT_SAFE });
    if (!app || app.deletedAt) throw new NotFoundException('Application not found');
    return app;
  }

  async create(dto: CreateApplicationDto, createdById: string) {
    const appId = dto.appId.trim();
    const existing = await this.prisma.application.findUnique({ where: { appId } });

    if (existing && !existing.deletedAt) {
      throw new ConflictException('An application with this App ID already exists');
    }

    if (existing) {
      await this.assertCountryCanChange(existing.id, dto.country);
      // A restored credential is a new trust boundary. Keep any previously
      // configured receiver URL encrypted for an administrator to review, but
      // never reactivate it implicitly with the Application.
      await this.prisma.didiOrderWebhookForwardTarget.updateMany({
        where: { applicationId: existing.id },
        data: { enabled: false, revision: { increment: 1 } },
      });
      return this.prisma.application.update({
        where: { id: existing.id },
        data: {
          appName: dto.appName.trim(),
          country: dto.country,
          appSecret: encrypt(dto.appSecret, this.encKey),
          createdById,
          deletedAt: null,
          // Restoring a soft-deleted credential is a new authorization
          // boundary: legacy clients must not silently revive PROD access.
          didiBindingEnvironment: dto.didiBindingEnvironment ?? null,
          orderWebhookTokenEncrypted: null,
          orderWebhookTokenHash: null,
          orderWebhookCreatedAt: null,
          orderWebhookRotatedAt: null,
          orderWebhookDisabledAt: null,
          orderWebhookProfitMode: null,
          orderWebhookProfitValue: null,
          orderWebhookNativeToMxn: null,
          orderWebhookMxnPerUsd: null,
        },
        select: SELECT_SAFE,
      });
    }

    try {
      return await this.prisma.application.create({
        data: {
          appId,
          appName: dto.appName.trim(),
          country: dto.country,
          appSecret: encrypt(dto.appSecret, this.encKey),
          didiBindingEnvironment: dto.didiBindingEnvironment ?? null,
          createdById,
        },
        select: SELECT_SAFE,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An application with this App ID already exists');
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateApplicationDto) {
    const application = await this.findOne(id);
    const countryChanged = !!dto.country && dto.country !== application.country;
    if (countryChanged) {
      await this.assertCountryCanChange(id, dto.country!);
    }
    const data: Record<string, unknown> = {};
    if (dto.appName) data.appName = dto.appName.trim();
    if (dto.appSecret) data.appSecret = encrypt(dto.appSecret, this.encKey);
    if (dto.country) data.country = dto.country;
    if (countryChanged) {
      // Commission percentages and native-currency FX are country-specific.
      // Clear the whole snapshot configuration rather than silently applying
      // a rate that was entered for a different currency.
      data.orderWebhookProfitMode = null;
      data.orderWebhookProfitValue = null;
      data.orderWebhookNativeToMxn = null;
      data.orderWebhookMxnPerUsd = null;
    }
    if (dto.didiBindingEnvironment !== undefined) {
      data.didiBindingEnvironment = dto.didiBindingEnvironment;
    }
    return this.prisma.application.update({ where: { id }, data, select: SELECT_SAFE });
  }

  private async assertCountryCanChange(id: string, country: Country) {
    const conflictingBrand = await this.prisma.brand.findFirst({
      where: { applicationId: id, country: { not: country } },
      select: { brandName: true, country: true },
      orderBy: { brandName: 'asc' },
    });
    if (conflictingBrand) {
      throw new ConflictException(
        `Country cannot be changed while the application is linked to ${conflictingBrand.brandName} (${conflictingBrand.country})`,
      );
    }
  }

  async remove(id: string) {
    await this.findOne(id);
    // Fail closed before removing the Application. If the following soft
    // delete fails, forwarding still remains safely disabled.
    await this.prisma.didiOrderWebhookForwardTarget.updateMany({
      where: { applicationId: id },
      data: { enabled: false, revision: { increment: 1 } },
    });
    return this.prisma.application.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        orderWebhookTokenEncrypted: null,
        orderWebhookTokenHash: null,
        orderWebhookCreatedAt: null,
        orderWebhookRotatedAt: null,
        orderWebhookDisabledAt: new Date(),
      },
      select: SELECT_SAFE,
    });
  }

  async getOrderWebhook(id: string) {
    const application = await this.orderWebhookApplication(id);
    return this.orderWebhookResponse(application);
  }

  async createOrderWebhook(id: string) {
    const application = await this.orderWebhookApplication(id);
    if (
      application.orderWebhookTokenEncrypted
      && application.orderWebhookTokenHash
      && !application.orderWebhookDisabledAt
    ) {
      return this.orderWebhookResponse(application);
    }

    // Claim generation atomically. Two simultaneous POSTs must both return the
    // same winning URL; an unconditional update would let the loser return a
    // token that was already invalidated by the winner.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const now = new Date();
      const token = this.newOrderWebhookToken();
      try {
        const claimed = await this.prisma.application.updateMany({
          where: { id, deletedAt: null, orderWebhookTokenHash: null },
          data: {
            orderWebhookTokenEncrypted: encrypt(token, this.encKey),
            orderWebhookTokenHash: this.hashOrderWebhookToken(token),
            orderWebhookCreatedAt: now,
            orderWebhookRotatedAt: null,
            orderWebhookDisabledAt: null,
          },
        });
        const winner = await this.orderWebhookApplication(id);
        if (claimed.count === 1) return this.orderWebhookResponse(winner);
        if (winner.orderWebhookTokenEncrypted && winner.orderWebhookTokenHash) {
          return this.orderWebhookResponse(winner);
        }
      } catch (error) {
        if (!this.isUniqueConstraintError(error) || attempt === 2) throw error;
      }
    }
    throw new InternalServerErrorException('Order webhook could not be generated');
  }

  async rotateOrderWebhook(id: string) {
    const application = await this.orderWebhookApplication(id);
    const now = new Date();
    const token = this.newOrderWebhookToken();
    // Compare-and-swap the token so simultaneous rotations that observed the
    // same URL coalesce instead of returning two URLs where one is already
    // invalid. A later, deliberate rotation still observes the new hash and
    // rotates it normally.
    await this.prisma.application.updateMany({
      where: {
        id,
        deletedAt: null,
        orderWebhookTokenHash: application.orderWebhookTokenHash,
      },
      data: {
        orderWebhookTokenEncrypted: encrypt(token, this.encKey),
        orderWebhookTokenHash: this.hashOrderWebhookToken(token),
        orderWebhookCreatedAt: application.orderWebhookCreatedAt ?? now,
        orderWebhookRotatedAt: now,
        orderWebhookDisabledAt: null,
      },
    });
    return this.orderWebhookResponse(await this.orderWebhookApplication(id));
  }

  async disableOrderWebhook(id: string) {
    await this.orderWebhookApplication(id);
    const updated = await this.prisma.application.update({
      where: { id },
      data: {
        orderWebhookTokenEncrypted: null,
        orderWebhookTokenHash: null,
        orderWebhookDisabledAt: new Date(),
      },
      select: ORDER_WEBHOOK_SELECT,
    });
    return this.orderWebhookResponse(updated);
  }

  async updateOrderWebhookSettings(id: string, dto: UpdateOrderWebhookSettingsDto) {
    if (typeof dto.autoAccept !== 'boolean') throw new BadRequestException('autoAccept must be a boolean');
    if (dto.secondConfirmation !== undefined && typeof dto.secondConfirmation !== 'boolean') {
      throw new BadRequestException('secondConfirmation must be a boolean');
    }
    if (dto.secondDelaySeconds !== undefined && (!Number.isInteger(dto.secondDelaySeconds)
      || dto.secondDelaySeconds < 1 || dto.secondDelaySeconds > 120)) {
      throw new BadRequestException('secondDelaySeconds must be an integer between 1 and 120');
    }
    await this.orderWebhookApplication(id);
    const updated = await this.prisma.application.update({
      where: { id },
      data: {
        orderWebhookAutoAccept: dto.autoAccept,
        ...(dto.secondConfirmation !== undefined ? { orderWebhookSecondConfirmation: dto.secondConfirmation } : {}),
        ...(dto.secondDelaySeconds !== undefined ? { orderWebhookSecondDelaySeconds: dto.secondDelaySeconds } : {}),
      },
      select: ORDER_WEBHOOK_SELECT,
    });
    return this.orderWebhookResponse(updated);
  }
  async updateOrderWebhookFinance(id: string, dto: UpdateOrderWebhookFinanceDto) {
    const application = await this.orderWebhookApplication(id);
    const mode = dto.mode !== undefined ? dto.mode : application.orderWebhookProfitMode;
    if (mode === null) {
      const cleared = await this.prisma.application.update({
        where: { id },
        data: {
          orderWebhookProfitMode: null,
          orderWebhookProfitValue: null,
          orderWebhookNativeToMxn: null,
          orderWebhookMxnPerUsd: null,
        },
        select: ORDER_WEBHOOK_SELECT,
      });
      return this.orderWebhookResponse(cleared);
    }
    if (!mode) {
      throw new BadRequestException('Profit mode is required to enable financial estimates');
    }

    const value = this.financeDecimal(
      dto.value !== undefined ? dto.value : application.orderWebhookProfitValue,
      'Profit value',
    );
    const mxnPerUsd = this.financeDecimal(
      dto.mxnPerUsdRate !== undefined
        ? dto.mxnPerUsdRate
        : application.orderWebhookMxnPerUsd,
      'MXN per USD rate',
    );
    if (mode === DidiOrderWebhookProfitMode.percentage && value.gt(100)) {
      throw new BadRequestException('Percentage profit value must be at most 100');
    }

    let nativeToMxn: Prisma.Decimal | null = null;
    if (mode === DidiOrderWebhookProfitMode.percentage && application.country !== Country.MX) {
      nativeToMxn = this.financeDecimal(
        dto.nativeToMxnRate !== undefined
          ? dto.nativeToMxnRate
          : application.orderWebhookNativeToMxn,
        'Native currency to MXN rate',
      );
    }

    const updated = await this.prisma.application.update({
      where: { id },
      data: {
        orderWebhookProfitMode: mode,
        orderWebhookProfitValue: value,
        orderWebhookNativeToMxn: nativeToMxn,
        orderWebhookMxnPerUsd: mxnPerUsd,
      },
      select: ORDER_WEBHOOK_SELECT,
    });
    return this.orderWebhookResponse(updated);
  }

  async updateOrderWebhookForwarding(
    id: string,
    dto: UpdateOrderWebhookForwardingDto,
  ) {
    await this.orderWebhookApplication(id);
    const existing = await this.prisma.didiOrderWebhookForwardTarget.findUnique({
      where: { applicationId: id },
      select: {
        id: true,
        enabled: true,
        timeoutSeconds: true,
        retryOnNoResponse: true,
        revision: true,
        urlEncrypted: true,
      },
    });

    const current = existing ?? await this.forwardingDefaults(id);
    let settings: ReturnType<typeof normalizeForwardingSettings>;
    try { settings = normalizeForwardingSettings(dto, current); }
    catch (error) { throw new BadRequestException((error as Error).message); }

    let validated: ReturnType<typeof validateForwardingUrl> | undefined;
    if (dto.url !== undefined) {
      try {
        validated = validateForwardingUrl(dto.url, this.production);
      } catch (error) {
        if (error instanceof ForwardingUrlError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
    }
    if (!existing && !validated) {
      throw new BadRequestException('Forwarding URL is required when creating the target');
    }

    if (existing) {
      let urlChanged = false;
      if (validated) {
        try {
          urlChanged = decrypt(existing.urlEncrypted, this.encKey) !== validated.url;
        } catch {
          urlChanged = true;
        }
      }
      const configurationChanged = urlChanged || existing.enabled !== dto.enabled;
      await this.prisma.didiOrderWebhookForwardTarget.update({
        where: { id: existing.id },
        data: {
          enabled: dto.enabled,
          ...settings,
          ...(configurationChanged ? { revision: { increment: 1 } } : {}),
          ...(validated
            ? {
              urlEncrypted: encrypt(validated.url, this.encKey),
              hostname: validated.hostname,
            }
            : {}),
        },
      });
    } else {
      await this.prisma.didiOrderWebhookForwardTarget.create({
        data: {
          applicationId: id,
          enabled: dto.enabled,
          ...settings,
          urlEncrypted: encrypt(validated!.url, this.encKey),
          hostname: validated!.hostname,
        },
      });
    }
    return this.getOrderWebhook(id);
  }

  private async orderWebhookApplication(id: string) {
    const application = await this.prisma.application.findUnique({
      where: { id },
      select: ORDER_WEBHOOK_SELECT,
    });
    if (!application || application.deletedAt) throw new NotFoundException('Application not found');
    return application;
  }

  private async orderWebhookResponse(
    application: Awaited<ReturnType<ApplicationsService['orderWebhookApplication']>>,
    clearToken?: string,
  ) {
    const [lastReceived, lastAccepted, lastFailed, forwarding] = await Promise.all([
      this.prisma.didiOrderWebhookEvent.findFirst({
        where: { applicationId: application.id },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      this.prisma.didiOrderWebhookEvent.findFirst({
        where: { applicationId: application.id, status: 'accepted' },
        orderBy: { acceptedAt: 'desc' },
        select: { acceptedAt: true },
      }),
      this.prisma.didiOrderWebhookEvent.findFirst({
        where: { applicationId: application.id, status: 'failed' },
        orderBy: { failedAt: 'desc' },
        select: { errorMessage: true, remoteErrmsg: true },
      }),
      this.orderWebhookForwardingResponse(application.id),
    ]);
    const common = {
      applicationId: application.id,
      appName: application.appName,
      createdAt: application.orderWebhookCreatedAt,
      rotatedAt: application.orderWebhookRotatedAt,
      autoAccept: application.orderWebhookAutoAccept !== false,
      secondConfirmation: application.orderWebhookSecondConfirmation !== false,
      secondDelaySeconds: application.orderWebhookSecondDelaySeconds ?? 10,
      lastReceivedAt: lastReceived?.createdAt ?? null,
      lastAcceptedAt: lastAccepted?.acceptedAt ?? null,
      lastError: lastFailed?.errorMessage ?? lastFailed?.remoteErrmsg ?? null,
      finance: {
        configured: application.orderWebhookProfitMode !== null,
        mode: application.orderWebhookProfitMode,
        value: application.orderWebhookProfitValue?.toString() ?? null,
        nativeToMxnRate: application.orderWebhookNativeToMxn?.toString() ?? null,
        mxnPerUsdRate: application.orderWebhookMxnPerUsd?.toString() ?? null,
        nativeCurrency: application.country === Country.MX
          ? 'MXN'
          : application.country === Country.CO
            ? 'COP'
            : 'CRC',
      },
      forwarding,
    };

    if (
      application.orderWebhookDisabledAt
      || !application.orderWebhookTokenEncrypted
      || !application.orderWebhookTokenHash
    ) {
      return {
        ...common,
        enabled: false,
        url: null,
      };
    }

    let token = clearToken;
    try {
      token ??= decrypt(application.orderWebhookTokenEncrypted, this.encKey);
    } catch {
      throw new InternalServerErrorException('Order webhook token could not be decrypted');
    }
    const actualHash = this.hashOrderWebhookToken(token);
    const storedHash = application.orderWebhookTokenHash;
    if (
      !/^[a-f0-9]{64}$/.test(storedHash)
      || actualHash.length !== storedHash.length
      || !timingSafeEqual(Buffer.from(actualHash, 'hex'), Buffer.from(storedHash, 'hex'))
    ) {
      throw new InternalServerErrorException('Order webhook token integrity check failed');
    }

    return {
      ...common,
      enabled: true,
      url: `${this.frontendUrl}/api/didi-order-webhooks/${token}`,
    };
  }

  // With no destination yet, the form and the first save must use the same default.
  private async forwardingDefaults(applicationId: string) {
    const kaBrand = await this.prisma.brand.findFirst({
      where: { applicationId, kaType: 'KA', deletedAt: null },
      select: { id: true },
    });
    return { retryOnNoResponse: !kaBrand };
  }

  private async orderWebhookForwardingResponse(applicationId: string) {
    const target = await this.prisma.didiOrderWebhookForwardTarget.findUnique({
      where: { applicationId },
      select: {
        enabled: true,
        timeoutSeconds: true,
        retryOnNoResponse: true,
        urlEncrypted: true,
        hostname: true,
        updatedAt: true,
        deliveries: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            attempts: true,
            httpStatus: true,
            createdAt: true,
            startedAt: true,
            deliveredAt: true,
            failedAt: true,
            errorMessage: true,
          },
        },
      },
    });
    if (!target) {
      return {
        enabled: false,
        ...normalizeForwardingSettings({}, await this.forwardingDefaults(applicationId)),
        url: null,
        hostname: null,
        updatedAt: null,
        lastDelivery: null,
      };
    }

    let url: string;
    try {
      url = decrypt(target.urlEncrypted, this.encKey);
    } catch {
      throw new InternalServerErrorException('Forwarding URL could not be decrypted');
    }
    return {
      enabled: target.enabled,
      ...normalizeForwardingSettings({}, target),
      url,
      hostname: target.hostname,
      updatedAt: target.updatedAt,
      lastDelivery: target.deliveries[0] ?? null,
    };
  }

  private newOrderWebhookToken() {
    return randomBytes(32).toString('base64url');
  }

  private hashOrderWebhookToken(token: string) {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  private isUniqueConstraintError(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private financeDecimal(value: string | Prisma.Decimal | null, label: string) {
    if (value === null) throw new BadRequestException(`${label} is required`);
    const decimal = new Prisma.Decimal(value);
    if (!decimal.isFinite() || decimal.lte(0) || decimal.gt(1_000_000_000)) {
      throw new BadRequestException(`${label} must be greater than zero and at most 1000000000`);
    }
    return decimal;
  }
}
