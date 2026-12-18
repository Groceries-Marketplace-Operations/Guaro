import type { Prisma } from '@prisma/client';

type Catalog = Pick<Prisma.TransactionClient, 'sftpApplication' | 'shop'>;
type Options = { shopExternalId?: string; sftpApplicationId?: string };

// StorePromotion has no brand column. Every shared source therefore needs its
// own allowed shop codes. Joining independent account and store lists would
// leak codes that are unique on one SFTP but ambiguous on another.
export async function promotionSourceScope(prisma: Catalog, brandId: string, options: Options = {}) {
  const active = { active: true, deletedAt: null, purpose: 'promotions' };
  const accounts = await prisma.sftpApplication.findMany({
    where: {
      ...active,
      ...(options.sftpApplicationId && { id: options.sftpApplicationId }),
      OR: [
        { brandLinks: { some: { brandId, brand: { deletedAt: null } } } },
        { brandLinks: { none: {} }, brandId, brand: { deletedAt: null } },
      ],
    },
    select: { id: true, linksUpdatedAt: true, brandLinks: { select: { brandId: true } } },
  });
  // A source narrowed to a single brand can still hold old rows from its
  // previous brands. Only untouched single-brand sources get legacy behavior.
  const scoped = accounts.filter(account => account.brandLinks.length > 1 || account.linksUpdatedAt != null);
  const scopedIds = new Set(scoped.map(account => account.id));
  const codes = new Map<string, string[]>();
  if (scoped.length) {
    const brandIds = [...new Set([brandId, ...scoped.flatMap(account => account.brandLinks.map(link => link.brandId))])];
    const shops = await prisma.shop.findMany({
      where: {
        brandId: { in: brandIds }, deletedAt: null, brand: { deletedAt: null },
        ...(options.shopExternalId && { appShopId: options.shopExternalId }),
      },
      select: { brandId: true, appShopId: true },
    });
    for (const shop of shops) {
      const code = shop.appShopId.trim();
      if (!code) continue;
      const list = codes.get(shop.brandId) ?? [];
      list.push(code);
      codes.set(shop.brandId, list);
    }
  }

  const sources: Prisma.SftpApplicationWhereInput[] = [];
  const rows: Prisma.StorePromotionWhereInput[] = [];
  for (const account of accounts) {
    const source = { id: account.id, linksUpdatedAt: account.linksUpdatedAt };
    const row: Prisma.StorePromotionWhereInput = {
      sftpApplicationId: account.id, sftpApplication: { ...active, linksUpdatedAt: account.linksUpdatedAt },
    };
    if (scopedIds.has(account.id)) {
      const otherCodes = new Set(account.brandLinks.filter(link => link.brandId !== brandId)
        .flatMap(link => codes.get(link.brandId) ?? []));
      const allowed = (codes.get(brandId) ?? []).filter(code => !otherCodes.has(code));
      if (!allowed.length) continue;
      row.shopExternalId = { in: allowed };
    }
    sources.push(source);
    rows.push(row);
  }
  // Explicitly deny empty scopes, even if a caller adds a separate search OR.
  const applications: Prisma.SftpApplicationWhereInput = sources.length
    ? { ...active, OR: sources } : { id: { in: [] } };
  const promotions: Prisma.StorePromotionWhereInput = rows.length
    ? { OR: rows } : { sftpApplicationId: { in: [] } };
  return { applications, promotions, scopedIds };
}
