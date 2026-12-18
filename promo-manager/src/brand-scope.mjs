// The account is the physical source. A brand is a destination boundary, even
// when the same credentials or external store code are used by several brands.
export function brandsOf(account) {
  const brands = account?.brands?.length ? account.brands : account?.brandId ? [account] : [];
  return brands.map(({ brandId, brandName }) => ({
    brandId: String(brandId), brandName: String(brandName || brandId),
  }));
}

export function selectedBrands(account, requested, { requireChoice = true } = {}) {
  const brands = brandsOf(account);
  const allowed = new Set(brands.map(brand => brand.brandId));
  if (requested === undefined || (Array.isArray(requested) && !requested.length && brands.length <= 1)) {
    if (brands.length > 1 && requireChoice) throw new Error('Selecciona al menos una marca de la cuenta SFTP.');
    return allowed;
  }
  if (!Array.isArray(requested) || !requested.length || requested.some(id => typeof id !== 'string' || !allowed.has(id))) {
    throw new Error('La selección contiene una marca no asociada a la cuenta SFTP.');
  }
  return new Set(requested);
}

// Resolve against ALL brands before filtering. Selecting just one brand must
// never make a duplicated app_shop_id appear to be unique.
export function scopeFiles(account, stores, files, selected) {
  const excluded = { unmatched: 0, ambiguous: 0, outsideSelection: 0 };
  if (brandsOf(account).length <= 1 && !account?.strictScope) return { files, excluded };
  const byCode = new Map();
  for (const store of stores) {
    if (store.sftpAccountId !== account.id) continue;
    const code = store.appShopId;
    byCode.set(code, byCode.has(code) ? null : store);
  }
  const included = [];
  for (const file of files) {
    const code = String(file.sourceShopId ?? '').trim();
    const store = byCode.get(code);
    if (store === undefined) excluded.unmatched++;
    else if (store === null) excluded.ambiguous++;
    else if (!selected.has(store.brandId)) excluded.outsideSelection++;
    else included.push({
      ...file, brandId: store.brandId, brandName: store.brandName, sourceStoreId: store.id,
    });
  }
  return { files: included, excluded };
}

export function verifySourceStore(dataset, file) {
  const codes = dataset.stats.sourceShops ?? [];
  if (codes.length !== 1 || String(codes[0]) !== String(file.sourceShopId)) {
    throw new Error('La tienda del contenido no coincide con la del nombre del archivo SFTP. Revisa el archivo.');
  }
}
