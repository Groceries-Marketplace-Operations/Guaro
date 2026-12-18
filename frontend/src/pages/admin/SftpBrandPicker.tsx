import { useQuery } from '@tanstack/react-query';
import { sftpApplicationsApi } from '../../api';
import type { SftpBrand, SftpPurpose } from '../../types';
import { countLabel, PURPOSES, useSftpSearch } from './sftpApplicationHelpers';

const PAGE_SIZE = 10;

interface Props {
  purpose: SftpPurpose;
  brands: SftpBrand[];
  onPurpose: (purpose: SftpPurpose) => void;
  onBrands: (brands: SftpBrand[]) => void;
}

function BrandLabel({ brand }: { brand: SftpBrand }) {
  return <span className="sftp-brand-label">
    <strong>{brand.brandName}</strong>
    <small>{brand.country} · <code>{brand.brandId}</code></small>
    <small>{brand.applicationName ? `API · ${brand.applicationName}` : 'Sin aplicación API'} · {countLabel(brand.storeCount, 'tienda')}</small>
  </span>;
}

export default function SftpBrandPicker({ purpose, brands, onPurpose, onBrands }: Props) {
  const { input, search, changeInput, page, setPage, waiting } = useSftpSearch();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['sftp-applications', 'brand-options', search, page],
    queryFn: () => sftpApplicationsApi.brandOptions({ page, limit: PAGE_SIZE, q: search || undefined }).then(r => r.data),
    enabled: !waiting,
  });
  const chosen = new Set(brands.map(brand => brand.id));
  const stores = brands.reduce((total, brand) => total + brand.storeCount, 0);
  const remove = (id: string) => onBrands(brands.filter(b => b.id !== id));
  const lastPage = Math.ceil((data?.total ?? 0) / PAGE_SIZE);

  return <>
    <fieldset className="sftp-purpose-picker">
      <legend className="form-label">Uso de la cuenta SFTP</legend>
      <div>
        {PURPOSES.map(({ value, label }) => <label key={value}>
          <input type="radio" name="sftp-purpose" checked={value === purpose} onChange={() => onPurpose(value)} />
          {label}
        </label>)}
      </div>
    </fieldset>
    <p className="sftp-association-note">
      Vincular una marca conserva sus otras cuentas SFTP y su aplicación API.
      {purpose === 'promotions' && ' Si eliges varias marcas, deben compartir la misma aplicación API de DiDi.'}
    </p>
    <div className="sftp-brand-grid">
      <section>
        <div className="sftp-picker-header"><label htmlFor="sftp-brand-search">Buscar marcas</label>
          {!waiting && data && <small>{countLabel(data.total, 'resultado')}</small>}
        </div>
        <div className="sftp-search-wrap">
          <input className="form-input" id="sftp-brand-search" type="search" autoComplete="off"
            placeholder="Nombre de marca o Brand ID" value={input} onChange={e => changeInput(e.target.value)} />
        </div>
        <div className="sftp-brand-list" key={page + ':' + search} aria-busy={isLoading || waiting}>
          {waiting || isLoading ? <p>Buscando marcas…</p> : isError ?
            <p role="alert">No se pudo cargar el catálogo. <button type="button" className="sftp-text-button" onClick={() => void refetch()}>Reintentar</button></p> :
            !data?.data.length ? <p>Sin resultados. Prueba con el nombre o el ID de la marca.</p> :
            data.data.map(brand =>
              <label key={brand.id} className={chosen.has(brand.id) ? 'is-linked' : ''}>
                <input type="checkbox" checked={chosen.has(brand.id)}
                  onChange={e => e.target.checked ? onBrands([...brands, brand]) : remove(brand.id)} />
                <BrandLabel brand={brand} />
              </label>)}
        </div>
        {!waiting && lastPage > 1 && <nav className="sftp-brand-pages" aria-label="Páginas de marcas">
          <button className="btn btn-ghost btn-sm" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <small aria-live="polite">{page} de {lastPage}</small>
          <button className="btn btn-ghost btn-sm" type="button" disabled={page === lastPage} onClick={() => setPage(page + 1)}>Siguiente</button>
        </nav>}
      </section>
      <section>
        <div className="sftp-picker-header">
          <strong>Marcas elegidas</strong>
          {brands.length > 0 && <button className="sftp-text-button" type="button" onClick={() => onBrands([])}>Quitar todas</button>}
        </div>
        <div className="sftp-links-total" aria-live="polite">{countLabel(brands.length, 'marca')} · {countLabel(stores, 'tienda')}</div>
        <div className="sftp-brand-list">
          {brands.length === 0 && <p>Selecciona las marcas que usan esta cuenta. Puedes guardar la cuenta sin vínculos.</p>}
          {brands.map(brand => <div key={brand.id}>
            <BrandLabel brand={brand} />
            <button type="button" className="sftp-text-button" aria-label={`Quitar ${brand.brandName}`} onClick={() => remove(brand.id)}>Quitar</button>
          </div>)}
        </div>
      </section>
    </div>
  </>;
}
