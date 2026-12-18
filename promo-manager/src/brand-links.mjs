import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// Prisma is provided by the backend build in /app. Do not load it when
// running the standalone CLI or when a test supplies an in-memory provider.
const require = createRequire(import.meta.url);
let client;
function database() {
  if (!client) {
    const { PrismaClient } = require('@prisma/client');
    client = new PrismaClient();
  }
  return client;
}

export function linkedAccounts(rows) {
  if (!Array.isArray(rows)) throw new Error('No se pudieron verificar las cuentas de promociones.');
  const identities = new Set(), names = new Set();
  for (const row of rows) {
    const name = row.accountName?.trim().toLowerCase();
    if (!name || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.sftpApplicationId)
        || names.has(name) || identities.has(row.sftpApplicationId)
        || !Array.isArray(row.brandIds) || row.brandIds.some(id => typeof id !== 'string' || !/^\d{1,64}$/.test(id))
        || new Set(row.brandIds).size !== row.brandIds.length) {
      throw new Error('Revisa las cuentas duplicadas o las marcas no válidas en Aplicaciones SFTP.');
    }
    names.add(name);
    identities.add(row.sftpApplicationId);
  }
  return {
    revision: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    accounts: rows,
  };
}

export async function readBrandLinks(db) {
  let accounts;
  try {
    accounts = await (db ?? database()).sftpApplication.findMany({
      where: {
        purpose: 'promotions', deletedAt: null, active: true,
        fileIntegrationRules: { some: { kind: 'complex_promotion_reader', deletedAt: null, active: true } },
      },
      orderBy: { id: 'asc' },
      select: {
        id: true, name: true, linksUpdatedAt: true,
        brandLinks: {
          where: { brand: { deletedAt: null } },
          orderBy: { brandId: 'asc' },
          select: { brand: { select: {
            brandId: true,
            application: { select: { id: true, appName: true, deletedAt: true } },
          } } },
        },
      },
    });
  } catch {
    throw new Error('No se pudieron leer las marcas en Aplicaciones SFTP de Tequila. Inténtalo de nuevo.');
  }
  return linkedAccounts(accounts.map(account => {
    const brands = account.brandLinks.map(link => link.brand);
    const app = brands[0]?.application;
    const sameApplication = app && !app.deletedAt && brands.every(brand => brand.application?.id === app.id);
    return {
      sftpApplicationId: account.id, accountName: account.name, editedAt: account.linksUpdatedAt,
      brandIds: brands.map(brand => brand.brandId),
      applicationId: sameApplication ? app.id : null,
      applicationName: sameApplication ? app.appName : null,
    };
  }));
}
