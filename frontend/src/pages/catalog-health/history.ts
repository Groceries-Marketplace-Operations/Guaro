import type { Result } from './catalog';

export interface Report {
  id: string;
  account: string;
  file: string;
  created: number;
  rows: Result[];
  locations: string[];
  warnings: string[];
  reviewed: Set<string>;
  usage?: { calls: number; input: number; output: number };
}
export type Summary = Pick<Report, 'id' | 'account' | 'file' | 'created' | 'usage'> & { count: number };

function openHistory() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('tequila-catalog-health', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('reports', { keyPath: ['account', 'id'] });
      db.createObjectStore('summaries', { keyPath: ['account', 'id'] }).createIndex('account', 'account');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function openReport(account: string, id: string): Promise<Report> {
  const db = await openHistory();
  try {
    return await new Promise<Report>((resolve, reject) => {
      const req = db.transaction('reports').objectStore('reports').get([account, id]);
      req.onsuccess = () => req.result ? resolve(req.result) : reject(new Error('El análisis ya no está disponible.'));
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

// Las listas no necesitan cargar todos los productos. Guardar y depurar en la misma transacción.
export async function historyFor(account: string, change?: Report | string) {
  const db = await openHistory();
  try {
    return await new Promise<Summary[]>((resolve, reject) => {
      const tx = db.transaction(['summaries', 'reports'], change ? 'readwrite' : 'readonly');
      const summaries = tx.objectStore('summaries'), reports = tx.objectStore('reports');
      const remove = (id: string) => {
        reports.delete([account, id]);
        summaries.delete([account, id]);
      };
      if (typeof change === 'string') remove(change);
      else if (change) {
        const { id, file, created, usage, rows } = change;
        reports.put(change);
        summaries.put({ id, account, file, created, usage, count: rows.length });
      }
      const req = summaries.index('account').getAll(account);
      const limit = 15;
      let items: Summary[] = [];
      req.onsuccess = () => {
        items = req.result.sort((a, b) => b.created - a.created);
        if (change) items.slice(limit).forEach(item => remove(item.id));
      };
      tx.oncomplete = () => resolve(items.slice(0, limit));
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
