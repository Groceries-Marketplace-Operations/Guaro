import { unzipSync } from 'fflate';

export const SEP = ' > ';
export interface Product {
  ID: string;
  Producto: string;
  Categoria: string;
  Subcategoria: string;
  Ubicacion: string;
}
export interface Catalog {
  products: Product[];
  locations: string[];
  warnings: string[];
}
export type Outcome = 'MISPLACED' | 'CORRECT' | 'SIN_RESULTADO' | 'VALIDA' | 'INVALIDA';
export type Result = {
  ID: string; Producto: string; CategoriaActual: string; SubcategoriaActual: string;
  Resultado: Outcome; CategoriaSugerida: string; SubcategoriaSugerida: string;
  Confianza: number | ''; Motivo: string; Revisar: 'Sí' | 'No'; MotivoRevision: string;
  DescartadoEnVerificacion: string; PropuestaInicial: string;
};
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const clean = (str = '') => str.normalize('NFC').replace(/\s+/g, ' ').trim();
const elements = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag));
const plain = (el: Element) => elements(el, 't').map(t => t.textContent).join('');

// Adaptación del lector de CHE. Leer el XML crudo evita redondear los IDs de 19 dígitos.
function sheets(buffer: ArrayBuffer) {
  let bytes = 0;
  const zip = unzipSync(new Uint8Array(buffer), { filter(file) {
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(file.name)) return false;
    bytes += file.originalSize;
    if (bytes > 96 * 1024 * 1024) throw new Error('El libro es demasiado grande. Divide el catálogo en varios archivos.');
    return true;
  } });
  const decoder = new TextDecoder();
  function read(path: string) {
    if (!zip[path]) throw new Error('El archivo no es un libro .xlsx válido.');
    const doc = new DOMParser().parseFromString(decoder.decode(zip[path]), 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('El libro contiene una hoja dañada.');
    return doc;
  }
  const shared = zip['xl/sharedStrings.xml'] ? elements(read('xl/sharedStrings.xml'), 'si').map(plain) : [];
  const paths = new Map(elements(read('xl/_rels/workbook.xml.rels'), 'Relationship').map(rel => {
    const path = rel.getAttribute('Target') ?? '';
    return [rel.getAttribute('Id'), path.startsWith('/') ? path.slice(1) : 'xl/' + path.replace(/^\.\//, '')];
  }));
  const tabs = elements(read('xl/workbook.xml'), 'sheet');
  return (name: string) => {
    const tab = tabs.find(item => normalize(item.getAttribute('name') ?? '') === normalize(name));
    const path = tab && paths.get(tab.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? tab.getAttribute('r:id'));
    if (!path) throw new Error('Falta la hoja «' + name + '». Usa el archivo de ejemplo como referencia.');
    return elements(read(path), 'row').map(row => {
      const fields: string[] = [];
      for (const cell of elements(row, 'c')) {
        const col = cell.getAttribute('r')?.match(/^[A-Z]{1,3}/)?.[0];
        const pos = col ? [...col].reduce((i, c) => i * 26 + c.charCodeAt(0) - 64, 0) - 1 : fields.length;
        const t = cell.getAttribute('t');
        const value = elements(cell, 'v')[0]?.textContent ?? '';
        fields[pos] = clean(t === 'inlineStr' ? plain(cell) : t === 's' ? shared[Number(value)] : value);
      }
      return fields;
    }).filter(row => row.some(Boolean));
  };
}

export function readCatalog(buffer: ArrayBuffer): Catalog {
  const sheet = sheets(buffer);
  function columns(row: string[] = [], names: string[], name: string) {
    return names.map(label => {
      const index = row.findIndex(c => normalize(c ?? '') === normalize(label));
      if (index < 0) throw new Error('Falta la columna «' + label + '» en la hoja ' + name + '.');
      return index;
    });
  }
  const pair = ['Categoría', 'Subcategoría'];
  const [header, ...categories] = sheet('Categorias');
  const [cat, sub] = columns(header, pair, 'Categorias');
  const locations = new Set<string>();
  for (const row of categories) {
    if (!row[cat] || !row[sub]) continue;
    if (row[cat].includes(SEP) || row[sub].includes(SEP)) throw new Error('Quita el separador « > » de los nombres de categoría y subcategoría.');
    locations.add(row[cat] + SEP + row[sub]);
  }
  if (!locations.size) throw new Error('La hoja Categorias no contiene pares válidos.');
  const [labels, ...rows] = sheet('Catalogo');
  const [id, product, c, s] = columns(labels, ['ID', 'Producto', ...pair], 'Catalogo');
  const seen = new Set<string>(), products: Product[] = [], warnings: string[] = [];
  let missing = 0, duplicates = 0;
  for (const row of rows) {
    if (!row[id] || !row[product]) { missing++; continue; }
    if (seen.has(row[id])) { duplicates++; continue; }
    seen.add(row[id]);
    const Categoria = row[c] ?? '', Subcategoria = row[s] ?? '';
    products.push({ ID: row[id], Producto: row[product], Categoria, Subcategoria, Ubicacion: Categoria + SEP + Subcategoria });
  }
  if (!products.length) throw new Error('No hay productos con ID y nombre en la hoja Catalogo.');
  if (missing) warnings.push('Filas omitidas por falta de ID o de nombre (' + missing + ').');
  if (duplicates) warnings.push('Filas con ID repetido (' + duplicates + '). Se conservó la primera aparición.');
  return { products, locations: [...locations], warnings };
}

export function validateCatalog(catalog: Catalog): Result[] {
  const valid = new Set(catalog.locations);
  return catalog.products.map(p => {
    const ok = valid.has(p.Ubicacion);
    return {
      ID: p.ID, Producto: p.Producto, CategoriaActual: p.Categoria, SubcategoriaActual: p.Subcategoria,
      Resultado: ok ? 'VALIDA' : 'INVALIDA', CategoriaSugerida: '', SubcategoriaSugerida: '', Confianza: '',
      Motivo: ok ? 'La combinación existe en Categorias.' : 'La combinación no figura en Categorias.',
      Revisar: ok ? 'No' : 'Sí', MotivoRevision: ok ? '' : 'Verifica la categoría y la subcategoría.',
      DescartadoEnVerificacion: '', PropuestaInicial: '',
    };
  });
}
