import { strToU8, zipSync } from 'fflate';
import type { Result } from './catalog';

const exports = {
  all: 'resultado_completo.xlsx',
  move: 'misplaced_items.xlsx',
  review: 'para_revisar.xlsx',
};
const columns: (keyof Result)[] = [
  'ID', 'Producto', 'CategoriaActual', 'SubcategoriaActual', 'CategoriaSugerida',
  'SubcategoriaSugerida', 'Confianza', 'Motivo', 'Revisar', 'MotivoRevision',
];
const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xml = (s: string) => s.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Las cadenas se escriben como texto, incluyendo IDs largos y valores que empiezan con "=".
function row(n: number, values: (string | number)[]) {
  const cells = values.map((value, i) => {
    const ref = String.fromCharCode(65 + i) + n;
    return typeof value === 'number'
      ? `<c r="${ref}"><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  });
  return `<row r="${n}">${cells.join('')}</row>`;
}

function workbook(header: string[], data: string[]) {
  const dimension = 'A1:' + String.fromCharCode(64 + header.length) + (data.length + 1);
  const widths = header.map((h, i) => {
    const width = /Producto|Motivo|Propuesta/.test(h) ? 45 : Math.max(22, h.length + 4);
    return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
  });
  const rels = (type: string, target: string) => strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="${relNS}/${type}" Target="${target}"/></Relationships>`);
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      </Types>`),
    '_rels/.rels': rels('officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${sheetNS}" xmlns:r="${relNS}"><sheets><sheet name="Resultados" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': rels('worksheet', 'worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${sheetNS}"><dimension ref="${dimension}"/>
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols>${widths.join('')}</cols><sheetData>${row(1, header)}${data.join('')}</sheetData><autoFilter ref="${dimension}"/></worksheet>`),
  }, { level: 3 });
}

export function download(kind: keyof typeof exports, rows: Result[], reviewed: Set<string>) {
  const fields = kind === 'all' ? Object.keys(rows[0]) as (keyof Result)[] : columns;
  const selected = kind === 'all' ? rows : rows
    .filter(r => kind === 'move' ? r.Resultado === 'MISPLACED' : r.Revisar === 'Sí' && !reviewed.has(r.ID))
    .sort((a, b) => Number(b.Confianza) - Number(a.Confianza));
  const data = selected.map((r, i) => {
    const values = fields.map(f => r[f]);
    if (kind === 'all') values.push(reviewed.has(r.ID) ? 'Sí' : 'No');
    return row(i + 2, values);
  });
  const bytes = workbook(kind === 'all' ? [...fields, 'Revisado'] : fields, data);
  const a = document.createElement('a');
  a.download = exports[kind];
  a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
