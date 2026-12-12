'use strict';
// Run inside the target backend with the NDJSON from map-sftp-dictionary on stdin.
// Replaces the previous successful inventory atomically; stale records cannot win.
const { PrismaClient, Prisma } = require('@prisma/client');
const { createInterface } = require('node:readline');
function groupWorkbookLayouts(report) {
  for (const family of report.families ?? []) {
    const groups = new Map();
    for (const variant of family.variants) {
      if (!variant.sheet) continue;
      const sheet = variant.sheet.replace(/\d{8,14}/g, '{fecha}');
      const key = JSON.stringify([
        sheet,
        variant.format,
        variant.reason,
        variant.encoding,
        variant.delimiter,
        variant.hasHeader,
        variant.columns.map((c) => c.name),
      ]);
      if (!groups.has(key)) groups.set(key, { ...variant, sheet, examples: [], rows: 0 });
      const out = groups.get(key);
      out.rows += variant.rows;
      out.examples.push(...variant.examples.map((example) => ({ ...example, sheet: variant.sheet })));
      out.columns.forEach((c, i) => {
        c.types = [...new Set([...c.types, ...variant.columns[i].types])].sort();
      });
    }
    family.variants = [...family.variants.filter((variant) => !variant.sheet), ...groups.values()];
  }
}
async function main() {
  const db = new PrismaClient();
  try {
    const accounts = await db.sftpApplication.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
    });
    const byId = new Map(accounts.map((a) => [a.id, a])),
      seen = new Set(),
      reports = [];
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const r = JSON.parse(line.replace(/^\uFEFF/, ''));
      if (!byId.has(r.accountId) || byId.get(r.accountId).name !== r.name || seen.has(r.accountId))
        throw Error('Cuenta desconocida, renombrada o duplicada.');
      if (
        !['observed', 'empty', 'disabled', 'unavailable', 'partial'].includes(r.status) ||
        !Number.isFinite(Date.parse(r.checkedAt)) ||
        !Array.isArray(r.schedules)
      )
        throw Error('Informe inválido.');
      if (['observed', 'empty', 'partial'].includes(r.status) && !Array.isArray(r.families))
        throw Error('Familias ausentes.');
      groupWorkbookLayouts(r);
      seen.add(r.accountId);
      reports.push(r);
    }
    if (!reports.length || seen.size !== accounts.length)
      throw Error('Inventario incompleto para las cuentas registradas en el destino.');
    let applied = 0;
    await db.$transaction(async (tx) => {
      for (const r of reports) {
        const { accountId, name, ...report } = r;
        applied +=
          await tx.$executeRaw(Prisma.sql`INSERT INTO sftp_dictionary_snapshot (account_id, checked_at, report)
            VALUES (${accountId}::uuid, ${new Date(report.checkedAt)}, ${JSON.stringify(report)}::jsonb)
            ON CONFLICT (account_id) DO UPDATE SET checked_at=EXCLUDED.checked_at,
            report=CASE WHEN EXCLUDED.report->>'status' IN ('unavailable','disabled')
                         AND sftp_dictionary_snapshot.report->>'status' IN ('observed','partial','empty')
                        THEN sftp_dictionary_snapshot.report || jsonb_build_object('lastAttempt',jsonb_build_object(
                          'status',EXCLUDED.report->>'status','checkedAt',EXCLUDED.report->>'checkedAt'))
                        ELSE EXCLUDED.report END
            WHERE sftp_dictionary_snapshot.checked_at < EXCLUDED.checked_at
               OR (sftp_dictionary_snapshot.checked_at = EXCLUDED.checked_at
                   AND sftp_dictionary_snapshot.report IS DISTINCT FROM EXCLUDED.report
                   AND EXCLUDED.report->>'status' IN ('observed','empty','partial'))`);
      }
    });
    console.log('Cuentas verificadas: ' + seen.size + '. Observaciones nuevas guardadas: ' + applied + '.');
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
