import path from 'node:path';
import { parse } from 'csv-parse/sync';
import * as XLSX from 'xlsx';

const STANDARD_WIDTH = 14;
const START_COLUMN = 3;
const END_COLUMN = 4;
const SUPPORTED_TYPES = new Set([2, 4, 8]);
const TYPE_NAMES = {
  2: 'Descuento porcentual',
  4: 'Compra N, recibe M',
  8: 'Cantidad a precio fijo',
};

const normalizedHeader = value => String(value ?? '')
  .replace(/^\uFEFF/, '')
  .trim()
  .toLowerCase()
  .replace(/[\s_]+/g, '');

const recognizedHeaders = new Set([
  'shopid', 'storeid', 'activityid', 'activityname', 'activitydesc', 'startdate', 'enddate',
  'activitytype', 'activitttype', 'skuid', 'sku', 'discountamount',
  'discountpercentage', 'discpercentage', 'buynum', 'getnum', 'mxnn', 'mxnm',
  'bxgyx', 'bxgyy', 'finaldiscountedprice', 'activityaction', 'appitemid',
  'upc', 'discamount', 'discountperc', 'action',
]);

function requiredWallClock(value, label) {
  const text = String(value ?? '').trim().replace('T', ' ');
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
  if (!match) throw new Error(`${label} requiere YYYY-MM-DD HH:mm:ss.`);
  const [, yy, mm, dd, hh, mi, ss] = match.map(Number);
  const leap = yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (yy < 1 || mm < 1 || mm > 12 || dd < 1 || dd > days[mm - 1] || hh > 23 || mi > 59 || ss > 59) {
    throw new Error(`${label} contiene una fecha u hora inválida: ${text}.`);
  }
  return text;
}

function csvDelimiter(text) {
  const candidates = ['|', ',', ';', '\t'].map(delimiter => {
    try {
      const rows = parse(text, { delimiter, bom: true, relax_column_count: true, to: 8 });
      const populated = rows.filter(row => !row.every(value => String(value ?? '').trim() === ''));
      const widthMatches = populated.filter(row => row.length === STANDARD_WIDTH).length;
      const headerMatches = populated[0]?.filter(value => recognizedHeaders.has(normalizedHeader(value))).length ?? 0;
      return { delimiter, score: widthMatches * 10 + headerMatches };
    } catch {
      return { delimiter, score: 0 };
    }
  }).sort((left, right) => right.score - left.score);
  if (!candidates[0].score || candidates[0].score === candidates[1].score) {
    throw new Error('No se pudo detectar de forma segura el separador del archivo.');
  }
  return candidates[0].delimiter;
}

function dateColumns(row, fileName, excel = false) {
  if (!row || row.length !== STANDARD_WIDTH) throw new Error(fileName + ': se requieren 14 columnas.');
  const headers = row.map(normalizedHeader);
  const hasHeader = headers.filter(value => recognizedHeaders.has(value)).length >= 3;
  if (!hasHeader && !excel) return { first: 0, start: START_COLUMN, end: END_COLUMN, type: 5 };
  const column = (...names) => {
    const found = headers.flatMap((value, i) => names.includes(value) ? [i] : []);
    if (found.length !== 1) throw new Error(fileName + ': encabezado ausente o ambiguo para ' + names[0] + '.');
    return found[0];
  };
  // Match the converter's common fields. If it would fall back to a positional
  // layout, a reordered header is unsafe for writing.
  column('shopid', 'storeid');
  column('activityid');
  column('activityname', 'activitydesc');
  column('sku', 'skuid', 'appitemid', 'upc');
  column('activityaction', 'action');
  return { first: 1, start: column('startdate'), end: column('enddate'), type: column('activitytype', 'activitttype') };
}

function changedDates(row, cols, dates, types, context) {
  if (!types.has(Number(row[cols.type]))) return new Map();
  const normalize = value => value instanceof Date
    ? value.toISOString().slice(0, 19).replace('T', ' ')
    : String(value ?? '').trim().replace('T', ' ').replace(' :', ' ');
  const start = normalize(row[cols.start]);
  const end = normalize(row[cols.end]);
  if ((dates.startDate || start) > (dates.endDate || end)) {
    throw new Error(context + ': la fecha inicial quedaría después de la final.');
  }
  const changes = new Map();
  if (dates.startDate && dates.startDate !== start) changes.set(cols.start, dates.startDate);
  if (dates.endDate && dates.endDate !== end) changes.set(cols.end, dates.endDate);
  return changes;
}

// CSV has already been validated. Splice ASCII dates into the original bytes
// so other rows, line endings, quoting, BOM and Windows-1252 survive exactly.
function editRecord(bytes, delimiter, changes) {
  const chunks = [];
  let quoted = false, column = 0, from = 0, copied = 0, applied = 0;
  for (let i = 0; i <= bytes.length; i++) {
    if (bytes[i] === 34) quoted = !quoted;
    if (quoted || (i < bytes.length && bytes[i] !== delimiter.charCodeAt(0))) continue;
    const value = changes.get(column++);
    if (value) {
      const whole = bytes[from] === 34;
      chunks.push(bytes.subarray(copied, from), Buffer.from(whole ? '"' + value + '"' : value));
      copied = i;
      if (++applied === changes.size) break;
    }
    from = i + 1;
  }
  if (applied !== changes.size) throw new Error('No se pudo identificar la columna de fecha.');
  chunks.push(bytes.subarray(copied));
  return Buffer.concat(chunks);
}

function rewriteCsv(buffer, fileName, dates, encoding, types) {
  let text;
  try { text = new TextDecoder(encoding, { fatal: true }).decode(buffer); }
  catch { throw new Error(fileName + ': no se pudo leer usando ' + encoding + '.'); }
  const delimiter = csvDelimiter(text);
  const rows = parse(buffer, { delimiter, bom: true, relax_column_count: true, info: true,
    encoding: encoding === 'windows-1252' ? 'latin1' : 'utf8' });
  const cols = dateColumns(rows[0]?.record, fileName);
  const chunks = [];
  let changedRows = 0, cursor = 0;
  for (let i = cols.first; i < rows.length; i++) {
    const { record, info } = rows[i];
    if (record.every(value => !value.trim())) continue;
    const context = fileName + ', fila ' + info.lines;
    if (record.length !== STANDARD_WIDTH) throw new Error(context + ': se esperaban 14 columnas.');
    const changes = changedDates(record, cols, dates, types, context);
    if (!changes.size) continue;
    const start = i ? rows[i - 1].info.bytes : 0;
    let end = info.bytes;
    while (end > start && [10, 13].includes(buffer[end - 1])) end--;
    chunks.push(buffer.subarray(cursor, start), editRecord(buffer.subarray(start, end), delimiter, changes));
    cursor = end;
    changedRows++;
  }
  chunks.push(buffer.subarray(cursor));
  return { buffer: changedRows ? Buffer.concat(chunks) : buffer, changedRows, format: 'csv', encoding };
}

function rewriteExcel(buffer, fileName, dates, extension, types) {
  let workbook;
  try { workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, UTC: true }); }
  catch (error) { throw new Error(fileName + ': no se pudo abrir Excel: ' + error.message); }
  const sheets = workbook.SheetNames.map(name => workbook.Sheets[name]).filter(sheet => sheet['!ref']);
  if (sheets.length !== 1) throw new Error(fileName + ': se requiere una sola hoja de datos.');
  const sheet = sheets[0];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  if (range.s.r !== 0 || range.s.c !== 0 || range.e.c !== STANDARD_WIDTH - 1) {
    throw new Error(fileName + ': se requieren 14 columnas con encabezados desde A1.');
  }
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, blankrows: true, defval: '' });
  const cols = dateColumns(rows[0], fileName, true);
  let changedRows = 0;
  for (let r = 1; r < rows.length; r++) {
    const changes = changedDates(rows[r], cols, dates, types, fileName + ', fila ' + (r + 1));
    if (!changes.size) continue;
    for (const [c, value] of changes) {
      const key = XLSX.utils.encode_cell({ r, c });
      if (sheet[key]?.f || sheet[key]?.F) throw new Error(fileName + ': la celda ' + key + ' contiene una fórmula.');
      sheet[key] = { t: 's', v: value };
    }
    changedRows++;
  }
  const bookType = extension === '.xls' ? 'biff8' : 'xlsx';
  return { buffer: changedRows ? XLSX.write(workbook, { type: 'buffer', bookType }) : buffer, changedRows, format: bookType, encoding: null };
}

export function normalizeAutomationDates(input = {}) {
  const startDate = requiredWallClock(input.startDate, 'La fecha inicial');
  const endDate = requiredWallClock(input.endDate, 'La fecha final');
  if (startDate && endDate && startDate > endDate) throw new Error('La fecha inicial no puede ser posterior a la fecha final.');
  return { startDate, endDate };
}

export function rewritePromotionDates(buffer, fileName, input = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error(`${fileName}: el archivo está vacío.`);
  const dates = normalizeAutomationDates(input);
  if (!dates.startDate && !dates.endDate) return { buffer, changedRows: 0, format: null, encoding: input.encoding ?? 'utf-8', dates };
  const extension = path.extname(String(fileName)).toLowerCase();
  const types = new Set(input.types === undefined ? SUPPORTED_TYPES : selectedTypes(input.types));
  const rewritten = ['.xlsx', '.xls'].includes(extension)
    ? rewriteExcel(buffer, fileName, dates, extension, types)
    : rewriteCsv(buffer, fileName, dates, input.encoding ?? 'utf-8', types);
  return { ...rewritten, dates };
}

function selectedTypes(value) {
  if (!Array.isArray(value) || !value.length) throw new Error('Selecciona al menos un tipo de promoción.');
  const types = [...new Set(value.map(Number))];
  if (types.some(type => !SUPPORTED_TYPES.has(type))) throw new Error('Solo se admiten los tipos de promoción 2, 4 y 8.');
  return types;
}

function itemSignature(candidate) {
  return JSON.stringify(candidate?.item ?? null);
}

export function prepareDatasetForAutomation(dataset, inputTypes) {
  const types = selectedTypes(inputTypes);
  const typeSet = new Set(types);
  const selected = structuredClone(dataset);
  selected.promotions = selected.promotions.filter(promotion => typeSet.has(Number(promotion.payload.activity_type)));
  if (!selected.promotions.length) return {
    dataset: selected,
    rules: { duplicateRowsCollapsed: 0, zeroPercentItemsOmitted: 0, unsupportedPercentItemsOmitted: 0 },
    types,
  };
  const selectedKeys = new Set(selected.promotions.map(promotion => `${promotion.sourceShopId}\0${promotion.payload.activity_id}`));
  let duplicateRowsCollapsed = 0;
  for (const conflict of dataset.duplicateItemConflicts ?? []) {
    if (!selectedKeys.has(`${conflict.sourceShopId}\0${conflict.activityId}`)) continue;
    const signatures = new Set(conflict.candidates.map(itemSignature));
    if (signatures.size > 1) {
      throw new Error(`El UPC ${conflict.sku} tiene mecánicas diferentes en la actividad ${conflict.activityId}; requiere elegir una fila manualmente.`);
    }
    duplicateRowsCollapsed += Math.max(0, conflict.candidates.length - 1);
  }
  let zeroPercentItemsOmitted = 0;
  let unsupportedPercentItemsOmitted = 0;
  for (const promotion of selected.promotions) {
    if (Number(promotion.payload.activity_type) !== 2) continue;
    promotion.payload.item_activity_list = promotion.payload.item_activity_list.filter(item => {
      const percentage = item.discount_perc;
      if (percentage === 0) {
        zeroPercentItemsOmitted += 1;
        return false;
      }
      if (!Number.isInteger(percentage) || percentage < 5 || percentage > 99) {
        unsupportedPercentItemsOmitted += 1;
        return false;
      }
      return true;
    });
    if (!promotion.payload.item_activity_list.length) {
      throw new Error(`La actividad ${promotion.payload.activity_id} quedaría sin productos después de aplicar el rango de 5% a 99%.`);
    }
  }
  selected.stats = {
    ...selected.stats,
    promotions: selected.promotions.length,
    items: selected.promotions.reduce((total, promotion) => total + promotion.payload.item_activity_list.length, 0),
    sourceShops: [...new Set(selected.promotions.map(promotion => promotion.sourceShopId))],
  };
  selected.duplicateItemConflicts = [];
  selected.zeroDiscountItems = [];
  selected.unsupportedPercentageItems = [];
  return {
    dataset: selected,
    rules: { duplicateRowsCollapsed, zeroPercentItemsOmitted, unsupportedPercentItemsOmitted },
    types,
  };
}

export function automationTypeSummary(dataset) {
  const summary = new Map();
  for (const promotion of dataset.promotions ?? []) {
    const type = Number(promotion.payload.activity_type);
    const current = summary.get(type) ?? { type, name: TYPE_NAMES[type] ?? `Tipo ${type}`, promotions: 0, items: 0 };
    current.promotions += 1;
    current.items += promotion.payload.item_activity_list?.length ?? 0;
    summary.set(type, current);
  }
  return [...summary.values()].sort((left, right) => left.type - right.type);
}

export function promotionTypeName(type) {
  return TYPE_NAMES[Number(type)] ?? `Tipo ${type}`;
}
