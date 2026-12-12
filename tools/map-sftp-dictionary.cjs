'use strict';
// Run from the backend container: node - < tools/map-sftp-dictionary.cjs
// stdout contains one inventory record per account. No source rows or credentials are exported.
const path = require('node:path');
const { posix } = path;
const PRICE = ['app_shop_id', 'upc', 'sales_price', 'price_without_discount', 'reference_price', 'stock'];
// Ordered header observed in the YZAPromoProd promotions CSV.
const PROMO = [
  'ShopId',
  'activityId',
  'activityDesc',
  'startDate',
  'endDate',
  'activityType',
  'sku',
  'discountAmount',
  'discountPercentage',
  'MxN_N',
  'MxN_M',
  'BXGY_X',
  'BXGY_Y',
  'activityActionType',
];
const norm = (text) =>
  text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]/g, '');
const promoAliases = {
  activityname: 'activitydesc',
  activitttype: 'activitytype',
  activitytye: 'activitytype',
  skuid: 'sku',
  upc: 'sku',
  appitemid: 'sku',
  discamount: 'discountamount',
  discpercentage: 'discountpercentage',
  discountperc: 'discountpercentage',
  buynum: 'mxnn',
  getnum: 'mxnm',
  finaldiscountedprice: 'bxgyy',
  activityaction: 'activityactiontype',
  action: 'activityactiontype',
  storeid: 'shopid',
};
const dt = (value) => (value > 0 && Number.isFinite(value) ? new Date(value).toISOString() : null);
const MAX_BYTES = 32768;
const safeName = (name) => name !== '.' && name !== '..' && !/[\\/\0-\x1f]/.test(name);
function nameParts(name) {
  const ext = posix.extname(name).toLowerCase();
  const stem = name.slice(0, name.length - ext.length);
  let m = /^(preciosdidi(?:_suc)?|promocionesdidi|ofertas)_(.+?)_(\d{8,14})(_[\w-]+)?$/i.exec(stem);
  if (m)
    return { pattern: m[1].toLowerCase() + '_{tienda}_{fecha}' + (m[4] ? '_{lote}' : '') + ext, shop: m[2] };
  m = /^(DJ_PVP_DIDI_|FJ_PVP_DIDI_|PROCESED_?)(\d{8})_(\d{6})_([a-z0-9]+)$/i.exec(stem);
  if (m) return { pattern: m[1] + '{fecha}_{hora}_{tienda}' + ext, shop: m[4] };
  m = /^(catalogo_material)_(\w+)$/i.exec(stem);
  if (m) return { pattern: m[1] + '_{tienda}' + ext, shop: m[2] };
  return { pattern: stem.toLowerCase().replace(/\d+/g, '#') + ext, shop: null };
}
function readRows(text, sep, complete) {
  const rows = [];
  let row = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length && rows.length < 25; i++) {
    const c = text[i];
    if (c === '"' && quoted && text[i + 1] === '"') {
      cell += '"';
      i++;
      continue;
    }
    if (c === '"' && (quoted || !cell)) {
      quoted = !quoted;
      continue;
    }
    if (!quoted && c === sep) {
      row.push(cell.trim());
      cell = '';
      continue;
    }
    if (!quoted && (c === '\r' || c === '\n')) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += c;
  }
  if (complete && !quoted && rows.length < 25 && (row.length || cell)) {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}
function cellType(value) {
  if (!value) return 'vacío';
  if (/^[+-]?\d+$/.test(value)) return 'entero';
  if (/^[+-]?\d+[.,]\d+$/.test(value)) return 'decimal';
  if (/^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})(?:[ T].*)?$/.test(value)) return 'fecha';
  return 'texto';
}
const dateValue = (value) => cellType(value) === 'fecha' || /^(?:19|20)\d{6}(?:\d{6})?$/.test(value ?? '');
const numberOrEmpty = (value) => !value || ['entero', 'decimal'].includes(cellType(value));
const identifier = (s) => /^[\p{L}_][\p{L}\p{N}_ .%()/\-]{0,63}$/u.test(s);
const priceAliases = {
  storeid: 'appshopid',
  shopid: 'appshopid',
  ean: 'upc',
  pricewithdiscount: 'salesprice',
};
const isPriceHeader = (keys) => keys.map((k) => priceAliases[k] ?? k).join() === PRICE.map(norm).join();
const isPromoHeader = (keys) => keys.map(k => promoAliases[k] ?? k).join() === PROMO.map(norm).join();
function unknown(reason, encoding = null) {
  return { format: 'unverified', reason, encoding, delimiter: null, hasHeader: null, columns: [], rows: 0 };
}
function tableProfile(rows, sep, encoding, pattern) {
  if (!rows.length) return unknown('Sin filas completas en la muestra.', encoding);
  const first = rows[0],
    keys = first.map(norm),
    width = first.length;
  const known = new Set(
    [
      ...PRICE,
      ...PROMO,
      'app_item_id',
      'name',
      'description',
      'precio',
      'descripcion',
      'codigo',
      'cantidad',
      'EAN',
      'sku',
      'nombre',
      'tienda',
      'articulo',
      'id',
      'price',
      'item_id',
      'category',
      'url',
      'stock',
      'barcode',
      'discount',
      'normal_price',
      'shop_id',
      'IdSucursal',
      'fecha',
    ].map(norm),
  );
  const recognized = keys.filter((k) => known.has(k) || Object.hasOwn(promoAliases, k)).length;
  const safeHeader = first.every((x) => !x || identifier(x));
  const header =
    isPriceHeader(keys) ||
    isPromoHeader(keys) ||
    (safeHeader &&
      (recognized >= 2 ||
        (new Set(keys).size >= Math.ceil(width * 0.75) &&
          rows[1]?.some((x) => ['fecha', 'entero', 'decimal'].includes(cellType(x))))));
  const data = rows.slice(header ? 1 : 0);
  const consistent = data.every((row) => row.length === width);
  const matchesPrices =
    !header &&
    /^preciosdidi/i.test(pattern) &&
    width === 6 &&
    data.length &&
    data.every(
      (r) =>
        r[0] && /^\d{6,18}$/.test(r[1]) && r.slice(2, 5).every(numberOrEmpty) && r[5] && numberOrEmpty(r[5]),
    );
  const matchesPromo =
    !header &&
    width === 14 &&
    data.length &&
    data.every(
      (r) =>
        r[0] &&
        r[1] &&
        dateValue(r[3]) &&
        dateValue(r[4]) &&
        /^\d+$/.test(r[5]) &&
        r[6] &&
        r.slice(7, 13).every(numberOrEmpty) &&
        /^[12]$/.test(r[13]),
    );
  const price = isPriceHeader(keys) || matchesPrices,
    promo = isPromoHeader(keys) || matchesPromo;
  const standard = sep === '|' && consistent && (price || promo);
  let format = 'custom';
  if (standard) format = promo ? 'didi_promotions' : 'didi_standard';
  if (
    !header &&
    !standard &&
    ((width === 14 && /^promocionesdidi/i.test(pattern)) || (width === 6 && /^preciosdidi/i.test(pattern))) &&
    consistent &&
    sep === '|'
  )
    format = 'unverified';
  const hasReference = /precio|promo|oferta|ofertas|offer|inventory|pvp|procesed/i.test(pattern);
  if (!standard && !hasReference && !price && !promo) format = 'unverified';
  const reason = standard
    ? (price ? 'Plantilla de precios y stock' : 'Plantilla de promociones de YZAPromoProd') +
      (header
        ? ' · encabezado y orden reconocidos.'
        : ' · posiciones y tipos compatibles en las filas leídas.')
    : !hasReference && !price && !promo
      ? 'Estructura documentada. Falta una plantilla de referencia para esta familia.'
      : !consistent
        ? 'Las filas de la muestra tienen distinto número de campos.'
        : format === 'unverified'
          ? 'El ancho coincide, pero los valores no permiten confirmar el orden de la plantilla.'
          : 'La estructura observada difiere de las plantillas de precios y promociones verificadas.';
  const names = header ? first : price ? PRICE : promo ? PROMO : [];
  const columns = Array.from({ length: width }, (_, i) => ({
    name: names[i] || null,
    types: [...new Set(data.map((r) => cellType(r[i])))].sort(),
  }));
  return { format, reason, encoding, delimiter: sep, hasHeader: Boolean(header), columns, rows: data.length };
}
function profile(bytes, size, pattern) {
  if (!bytes.length) return unknown('Archivo vacío.');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
    return unknown('Libro binario Excel XLS. Requiere lectura de hojas.');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b)
    return unknown('Contenedor ZIP u Office. Requiere inspección del contenido.');
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return unknown('Archivo comprimido gzip.');
  let encoding = 'UTF-8',
    text;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    encoding = 'UTF-16LE';
    text = new TextDecoder('utf-16le').decode(bytes);
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    encoding = 'UTF-16BE';
    text = new TextDecoder('utf-16be').decode(bytes);
  } else {
    if (bytes.subarray(0, 1000).includes(0)) return unknown('Contenido binario sin plantilla identificada.');
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytes.length < size });
    } catch {
      encoding = 'Windows-1252 (estimada)';
      text = new TextDecoder('windows-1252').decode(bytes);
    }
  }
  text = text.replace(/^\uFEFF/, '');
  if (/^\s*(?:<\?xml\b|<html\b|<!doctype\b|[\[{])/i.test(text))
    return unknown('Contenido JSON, XML o HTML; requiere identificación de campos.', encoding);
  const candidates = ['|', '\t', ';', ',']
    .map((sep) => ({ sep, rows: readRows(text, sep, bytes.length >= size) }))
    .filter((c) => c.rows[0]?.length > 1);
  function score(c) {
    const width = c.rows[0].length;
    return c.rows.filter((r) => r.length === width).length / c.rows.length + Math.min(width, 25) * 0.01;
  }
  candidates.sort((a, b) => score(b) - score(a));
  if (!candidates.length) {
    const lines = text.split(/\r\n|\r|\n/);
    if (bytes.length < size) lines.pop();
    const payload = lines.map((l) => l.trim()).filter(Boolean);
    if (
      payload.length > 1 &&
      !payload[0].includes('|') &&
      payload.slice(1, 4).every((l) => l.startsWith('"') && l.endsWith('"') && l.includes('|'))
    ) {
      const rows = payload.slice(1, 26).map((l) =>
        l
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim()),
      );
      const obs = tableProfile(rows, '|', encoding, pattern);
      return {
        ...obs,
        format: 'custom',
        reason: 'Línea introductoria y filas completas entre comillas con campos internos separados por |.',
      };
    }
    return unknown('Sin separador tabular reconocible en la muestra.', encoding);
  }
  const { rows, sep } = candidates[0];
  return tableProfile(rows, sep, encoding, pattern);
}
function frequency(files, timezone) {
  const times = files
    .map((f) => f.modifyTime)
    .filter((t) => Number.isFinite(t) && t > 0)
    .sort((a, b) => a - b);
  if (!times.length)
    return {
      timezone,
      days: 0,
      from: null,
      to: null,
      hours: [],
      medianMinutes: null,
      intervals: 0,
      byStore: false,
    };
  const last = times[times.length - 1],
    since = last - 30 * 86400000;
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const byStore = files.some((f) => f.shop),
    series = new Map(),
    days = new Set(),
    hours = new Set();
  const formatted = new Map();
  for (const f of files) {
    const t = f.modifyTime;
    if (!t || t < since) continue;
    const hour = Math.floor(t / 3600000);
    if (!formatted.has(hour)) formatted.set(hour, formatter.format(new Date(t)));
    const stamp = formatted.get(hour);
    days.add(stamp.slice(0, 10));
    hours.add(stamp.slice(-2));
    const key = f.shop ?? '';
    if (!series.has(key)) series.set(key, new Set());
    series.get(key).add(t);
  }
  const gaps = [];
  for (const values of series.values()) {
    const ordered = [...values].sort((a, b) => a - b);
    for (let i = 1; i < ordered.length; i++) gaps.push((ordered[i] - ordered[i - 1]) / 60000);
  }
  gaps.sort((a, b) => a - b);
  const first = times.find((t) => t >= since);
  return {
    timezone,
    days: days.size,
    from: dt(first),
    to: dt(last),
    hours: [...hours].sort(),
    medianMinutes:
      days.size >= 2 && gaps.length >= 2
        ? Math.round((gaps[(gaps.length - 1) >> 1] + gaps[gaps.length >> 1]) * 5) / 10
        : null,
    intervals: gaps.length,
    byStore,
  };
}
function samples(files) {
  const sorted = [...files].sort((a, b) => a.modifyTime - b.modifyTime || a.name.localeCompare(b.name));
  const chosen = new Set();
  for (let i = 0; i < 5; i++) chosen.add(sorted[Math.round((i * (sorted.length - 1)) / 4)]);
  const sizes = [...sorted].sort((a, b) => a.size - b.size);
  chosen.add(sizes[0]);
  chosen.add(sizes[sizes.length - 1]);
  const nonempty = sizes.find((f) => f.size);
  if (nonempty) chosen.add(nonempty);
  return [...chosen];
}
async function prefix(client, file, limit = MAX_BYTES) {
  const bytes = Buffer.alloc(Math.min(file.size, limit));
  if (!bytes.length) return bytes;
  const call = (method, ...args) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Sample timeout')), 15000);
      client.sftp[method](...args, (err, value) => {
        clearTimeout(timeout);
        if (err) reject(err);
        else resolve(value);
      });
    });
  const handle = await call('open', file.fullPath, 'r');
  let offset = 0;
  try {
    while (offset < bytes.length) {
      const n = await call('read', handle, bytes, offset, Math.min(32768, bytes.length - offset), offset);
      if (!n) break;
      offset += n;
    }
  } finally {
    await call('close', handle);
  }
  return bytes.subarray(0, offset);
}
function namedDaily(files) {
  const events = [];
  for (const f of files) {
    if (!f.shop) continue;
    const m = /_(20\d{6})(?:(\d{6})|_(\d+))\.[^.]+$/i.exec(f.name);
    if (m) events.push({ date: m[1], slot: m[2] ?? m[3], shop: f.shop });
  }
  if (!events.length) return null;
  const stamp = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  const end = events.reduce((max, e) => Math.max(stamp(e.date), max), 0),
    series = new Map(),
    days = new Set();
  for (const e of events) {
    if (stamp(e.date) < end - 29 * 86400000) continue;
    const key = e.shop + '|' + e.date;
    days.add(e.date);
    if (!series.has(key)) series.set(key, new Set());
    series.get(key).add(e.slot);
  }
  const counts = [...series.values()].map((s) => s.size).sort((a, b) => a - b);
  return days.size < 2
    ? null
    : {
        median: (counts[(counts.length - 1) >> 1] + counts[counts.length >> 1]) / 2,
        days: days.size,
        groups: counts.length,
      };
}
async function sampleProfiles(client, file, pattern) {
  const isExcel = /\.xlsx?$/i.test(file.name);
  if (isExcel && file.size <= 6 * 1024 * 1024 && typeof dictionaryWorkbook !== 'undefined') {
    const b = await client.get(file.fullPath);
    if (b[0] === 0xd0 || (b[0] === 0x50 && b[1] === 0x4b)) {
      const book = dictionaryWorkbook.read(b, {
        type: 'buffer',
        sheetRows: 25,
        cellFormula: false,
        cellHTML: false,
        cellStyles: false,
      });
      return book.SheetNames.map((sheet) => {
        const raw = dictionaryWorkbook.utils.sheet_to_json(book.Sheets[sheet], {
          header: 1,
          defval: '',
          raw: false,
          blankrows: false,
        });
        const rows = raw.slice(0, 25).map((row) => row.slice(0, 180).map((cell) => String(cell).trim()));
        const obs = tableProfile(rows, null, b[0] === 0xd0 ? 'Excel XLS' : 'Excel XLSX', pattern);
        return { ...obs, sheet };
      });
    }
    return [profile(b, file.size, pattern)];
  }
  return [profile(await prefix(client, file), file.size, pattern)];
}
const dataFile = /\.(?:csv|txt|tsv|dat|xml|jsonl?|xlsx?|zip|gz|psv|ods|parquet|bz2)$/i;
async function inspect(client, root, timezone) {
  const pending = [{ relative: '', full: root, depth: 0 }],
    families = new Map(),
    limits = [],
    directories = [];
  let skipped = 0;
  while (pending.length) {
    const dir = pending.shift();
    directories.push(dir.relative || '.');
    let listing;
    try {
      listing = await client.list(dir.full);
    } catch (e) {
      if (!dir.depth) throw e;
      limits.push('Sin acceso a ' + dir.relative);
      continue;
    }
    for (const f of listing) {
      if (!safeName(f.name) || f.name.startsWith('.') || /\.(tmp|part)$/i.test(f.name)) {
        skipped++;
        continue;
      }
      const relative = posix.join(dir.relative, f.name),
        fullPath = posix.join(dir.full, f.name);
      if (f.type === 'd') {
        if (dir.depth >= 5 || directories.length + pending.length >= 180)
          limits.push('Carpeta fuera del límite de exploración: ' + relative);
        else pending.push({ relative, full: fullPath, depth: dir.depth + 1 });
      } else if (f.type === '-' && dataFile.test(f.name)) {
        const info = nameParts(f.name),
          key = posix.join(dir.relative, info.pattern);
        if (!families.has(key)) families.set(key, []);
        families
          .get(key)
          .push({
            name: f.name,
            relative,
            fullPath,
            size: f.size,
            modifyTime: f.modifyTime,
            shop: info.shop,
          });
      } else {
        skipped++;
      }
    }
  }
  const results = [];
  for (const [pattern, files] of families) {
    const variants = new Map();
    for (const f of samples(files)) {
      let observations;
      try {
        observations = await sampleProfiles(client, f, posix.basename(pattern));
      } catch {
        observations = [unknown('No se pudo leer la muestra.')];
      }
      for (const obs of observations) {
        const key = JSON.stringify([
          obs.sheet,
          obs.format,
          obs.reason,
          obs.encoding,
          obs.delimiter,
          obs.hasHeader,
          obs.columns.map((c) => c.name),
        ]);
        if (!variants.has(key)) variants.set(key, { ...obs, examples: [], rows: 0 });
        const variant = variants.get(key);
        variant.rows += obs.rows;
        variant.examples.push({ file: f.relative, size: f.size, mtime: dt(f.modifyTime) });
        variant.columns.forEach(
          (c, i) => (c.types = [...new Set([...c.types, ...obs.columns[i].types])].sort()),
        );
      }
    }
    results.push({
      pattern,
      count: files.length,
      frequency: { ...frequency(files, timezone), namedDaily: namedDaily(files) },
      variants: [...variants.values()],
    });
  }
  return {
    directories,
    skipped,
    limits,
    families: results.sort((a, b) => a.pattern.localeCompare(b.pattern)),
  };
}
const rulesSelect = {
  fileIntegrationRules: {
    where: { deletedAt: null },
    select: {
      name: true,
      active: true,
      filePattern: true,
      kind: true,
      intervalMinutes: true,
      dailyTime: true,
      stockRunTimes: true,
      timezone: true,
    },
  },
  offerMenuUploadRules: {
    where: { deletedAt: null },
    select: { name: true, active: true, filePattern: true, scheduleHours: true, timezone: true },
  },
  sftpApiRules: {
    select: { active: true, fileRegex: true, schedules: true, brand: { select: { brandName: true } } },
  },
};
function schedules(a) {
  return [
    ...a.fileIntegrationRules.map((r) => ({
      name: r.name,
      pattern: r.filePattern,
      active: r.active,
      timezone: r.timezone,
      when: r.stockRunTimes?.length
        ? r.stockRunTimes.join(', ')
        : r.dailyTime
          ? 'Diario ' + r.dailyTime
          : r.intervalMinutes
            ? 'Cada ' + r.intervalMinutes + ' min'
            : 'Manual',
    })),
    ...a.offerMenuUploadRules.map((r) => ({
      name: r.name,
      pattern: r.filePattern,
      active: r.active,
      timezone: r.timezone,
      when: r.scheduleHours.map((v) => String(v).padStart(2, '0') + ':00').join(', ') || 'Manual',
    })),
    ...a.sftpApiRules.map((r) => ({
      name: 'SFTP → API · ' + r.brand.brandName,
      pattern: r.fileRegex,
      active: r.active,
      timezone: 'America/Mexico_City',
      when:
        Array.isArray(r.schedules) && r.schedules.length
          ? r.schedules.map((s) => s.time + ' ' + s.mode).join(', ')
          : 'Manual',
    })),
  ];
}
async function main() {
  const { PrismaClient } = require('@prisma/client');
  const { SftpConnectionService } = require(
    path.join(process.cwd(), 'dist/file-integrations/sftp-connection.service'),
  );
  const { ConfigService } = require('@nestjs/config');
  const db = new PrismaClient(),
    sftp = new SftpConnectionService(db, new ConfigService());
  try {
    const accounts = await db.sftpApplication.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, active: true, brand: { select: { country: true } }, ...rulesSelect },
      orderBy: { name: 'asc' },
    });
    let cursor = 0;
    async function worker() {
      while (cursor < accounts.length) {
        const a = accounts[cursor++],
          record = {
            accountId: a.id,
            name: a.name,
            checkedAt: new Date().toISOString(),
            status: 'disabled',
            schedules: schedules(a),
          };
        if (a.active) {
          try {
            const tz =
              { MX: 'America/Mexico_City', CO: 'America/Bogota', CR: 'America/Costa_Rica' }[
                a.brand?.country
              ] ?? 'UTC';
            const result = await sftp.withClient(a.id, (client, root) => inspect(client, root, tz));
            Object.assign(record, result, {
              status: result.limits.length ? 'partial' : result.families.length ? 'observed' : 'empty',
            });
          } catch {
            record.status = 'unavailable';
          }
        }
        console.log(JSON.stringify(record));
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await db.$disconnect();
  }
}
module.exports = { nameParts, readRows, profile, frequency, inspect };
if (require.main === module || process.argv[1] === '-')
  main().catch(() => {
    console.error('Inventario incompleto.');
    process.exitCode = 1;
  });
