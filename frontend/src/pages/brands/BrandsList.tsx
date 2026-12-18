import { useState, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Topbar from '../../components/layout/Topbar';
import Modal from '../../components/ui/Modal';
import Paginator from '../../components/ui/Paginator';
import { brandsApi, webhooksApi, appConfigApi } from '../../api';
import { brandStoreFetchApi } from './brandStoreFetch';
import { brandApplicationText } from './brandApplicationText';
import './brand-application.css';
import type { AppConfigOption } from '../../types';
import { useAuth } from '../../auth/AuthContext';
import './brand-directory.css';
import { intlLocaleForLang, useLang, useT } from '../../i18n';
import { hasPermission } from '../../auth/permissions';
import type { Brand, Country, KaType, MenuIntegration, PickingMode, PaymentMode, Paginated, Application, Webhook } from '../../types';

const COUNTRIES: Country[] = ['MX', 'CO', 'CR'];
const KA_TYPES: KaType[] = ['KA', 'CKA', 'SME'];
const MENU_INTEGRATIONS: MenuIntegration[] = ['api', 'api_whitelist', 'sftp', 'spreadsheets', 'bapp'];
const PICKING_MODES: PickingMode[] = ['merchant_picking_bapp', 'merchant_picking_dapp', 'dos_en_uno'];
const PAYMENT_MODES: PaymentMode[] = ['food_mode', 'prepaid_card', 'qr_code'];
const APP_LINKS = ['missing', 'linked'] as const;
const LIMIT = 25;

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
  </svg>
);
const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </svg>
);
const XIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" width="12" height="12">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

const COUNTRY_EMOJI: Record<Country, string> = { MX: '🇲🇽', CO: '🇨🇴', CR: '🇨🇷' };
const KA_STYLE: Record<KaType, { background: string; color: string }> = {
  KA:  { background: 'var(--orange-muted)', color: 'var(--orange-dark)' },
  CKA: { background: 'var(--blue-bg)',      color: 'var(--blue)'       },
  SME: { background: 'var(--green-bg)',     color: 'var(--green-text)' },
};

const directoryCopy = {
  en: { filters: 'More filters', error: 'Could not load brands.', application: 'API application', all: 'All brands',
    missing: 'Without API application', linked: 'With API application', missingBadge: 'No API app',
    createFetch: 'Create and fetch stores', saved: 'Brand saved. Could not confirm the store import. Open the brand to check its status.' },
  es: { filters: 'Más filtros', error: 'No se pudieron cargar las marcas.', application: 'Aplicación API', all: 'Todas',
    missing: 'Sin aplicación API', linked: 'Con aplicación API', missingBadge: 'Sin app API',
    createFetch: 'Crear y traer tiendas', saved: 'Marca guardada. No se pudo confirmar el inicio de la importación. Abre la marca para revisar el estado.' },
  'zh-CN': { filters: '更多筛选', error: '无法加载品牌。', application: 'API 应用', all: '全部',
    missing: '未关联 API 应用', linked: '已关联 API 应用', missingBadge: '未关联 API 应用',
    createFetch: '创建并获取门店', saved: '品牌已保存。无法确认门店导入是否已启动。打开品牌以查看状态。' },
};
const headers = ['colBrand', 'colCountry', 'colType', 'colMenu', 'colPicking', 'colPayment', 'colOp', 'colShops'];
function displayValue(value?: string | null) {
  if (!value) return '—';
  return value.replace(/_/g, ' ').replace(/\b(api|sftp|bapp|dapp|qr)\b/gi, part => part.toUpperCase());
}
function selectedValue<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find(option => option === value) ?? '';
}

function CreateApplicationPicker({ country, selected, onChoose }: {
  country: Country; selected: Application | null; onChoose: (application: Application | null) => void;
}) {
  const { lang } = useLang();
  const t = useT();
  const labels = brandApplicationText[lang];
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const waiting = search !== input.trim();
  const limit = 5;
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(input.trim()), 240);
    return () => window.clearTimeout(timer);
  }, [input]);
  const options = useQuery({
    queryKey: ['brand-create-applications', country, page, search],
    queryFn: () => brandStoreFetchApi.createOptions(country, { page, limit, q: search || undefined }),
    enabled: expanded && !selected && !waiting,
    retry: false,
  });
  const total = options.data?.total ?? 0;
  return <>
    <span className="form-label">{directoryCopy[lang].application} · {country} ({t('common.optional')})</span>
    {selected ? <div className="brand-app-summary">
      <div><strong>{selected.appName}</strong><code>{selected.appId}</code></div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChoose(null)}>{t('common.clear')}</button>
    </div> : <>
      <div className="brand-app-search">
        <SearchIcon />
        <input type="search" className="form-input" placeholder={labels.search} aria-label={labels.search} value={input}
          autoComplete="off" onFocus={() => setExpanded(true)} onClick={() => setExpanded(true)}
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); setExpanded(true); }
            if (event.key === 'Escape') setExpanded(false);
          }}
          onChange={event => { setInput(event.target.value); setPage(1); setExpanded(true); }} />
      </div>
      {expanded && <div className="brand-app-options" aria-busy={waiting || options.isLoading}>
        {waiting || options.isLoading ? <p role="status">{t('common.loading')}</p>
          : options.isError ? <p role="alert">{labels.loadError} <button type="button" className="btn btn-ghost btn-sm"
              onClick={() => void options.refetch()}>{labels.retry}</button></p>
          : !options.data?.data.length ? <p role="status">{search ? labels.noResults : <>
            {t('pages.brandsList.noAppsForCountry').replace('{country}', country)}{' '}
            <Link to="/applications" target="_blank" rel="noreferrer">{t('pages.brandsList.createOneArrow')}</Link>
          </>}</p>
          : options.data.data.map(app => <label key={app.id}>
            <input type="radio" name="createBrandApp" checked={false} onChange={() => onChoose(app)} />
            <strong>{app.appName}</strong><code>{app.appId}</code>
          </label>)}
      </div>}
      {expanded && !waiting && total > limit && <nav className="brand-app-pages" aria-label={labels.pages}>
        <span aria-live="polite">{(page - 1) * limit + 1}–{Math.min(page * limit, total)} {t('common.of')} {total}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>{labels.previous}</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page * limit >= total} onClick={() => setPage(page + 1)}>{labels.next}</button>
      </nav>}
    </>}
  </>;
}

export default function BrandsList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { account } = useAuth();
  const t = useT();
  const isBpo = account?.roles.includes('bpo') && !account?.roles.includes('admin') && !account?.roles.includes('super_admin');
  const canCreateBrand = hasPermission(account, 'brands.create');
  const canFetch = account?.roles.some(role => role === 'admin' || role === 'super_admin')
    && hasPermission(account, 'brands.update') && hasPermission(account, 'integrations.auto_stores_fetch.execute');
  const [open, setOpen] = useState(false);
  const { lang } = useLang();
  const locale = intlLocaleForLang(lang);
  const regionNames = useMemo(() => new Intl.DisplayNames(locale, { type: 'region' }), [locale]);
  const copy = directoryCopy[lang];
  const appCopy = brandApplicationText[lang];
  const local = window.location.port === '5273' && ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') ?? '';
  const [dq, setDq] = useState(q.trim());
  const [expanded, setExpanded] = useState(false);
  const rawPage = Number(searchParams.get('page'));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage < 1000000 ? rawPage : 1;
  const myBrands = Boolean(isBpo && searchParams.get('myBrands') === '1');
  const countryF = selectedValue(searchParams.get('country'), COUNTRIES);
  const kaF = selectedValue(searchParams.get('kaType'), KA_TYPES);
  const applicationF = selectedValue(searchParams.get('application'), APP_LINKS);
  const menuF = selectedValue(searchParams.get('menuIntegration'), MENU_INTEGRATIONS);
  const pickF = selectedValue(searchParams.get('pickingMode'), PICKING_MODES);
  const payF = selectedValue(searchParams.get('paymentMode'), PAYMENT_MODES);
  useEffect(() => {
    const timer = window.setTimeout(() => setDq(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  function changeFilter(key: string, value: string) {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (key !== 'page') next.delete('page');
      if (!value || (key === 'page' && value === '1')) next.delete(key);
      else next.set(key, value);
      return next;
    }, { replace: true });
  }

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [fetchIssue, setFetchIssue] = useState<Pick<Brand, 'id' | 'brandName'> | null>(null);
  const [form, setForm] = useState({
    brandId: '', brandName: '', category: '',
    country: 'MX' as Country,
    kaType: 'KA' as KaType,
    menuIntegration: '' as MenuIntegration | '',
    pickingMode: '' as PickingMode | '',
    paymentMode: '' as PaymentMode | '',
    application: null as Application | null,
    fetchStores: false,
    webhookIds: [] as string[],
  });

  const { data: bizCategories = [] } = useQuery<AppConfigOption[]>({
    queryKey: ['app-config', 'biz_category'],
    queryFn: () => appConfigApi.byCategory('biz_category').then(r => r.data as AppConfigOption[]),
    enabled: open,
  });

  const { data: allWebhooks = [] } = useQuery<Webhook[]>({
    queryKey: ['webhooks'],
    queryFn: () => webhooksApi.list().then(r => r.data),
    enabled: open,
  });

  const fetchId = canFetch && form.fetchStores ? form.application?.id : undefined;

  const params = {
    page, limit: LIMIT,
    ...(dq       && { q: dq }),
    ...(countryF && { country: countryF }),
    ...(kaF      && { kaType: kaF }),
    ...(applicationF && { application: applicationF }),
    ...(menuF    && { menuIntegration: menuF }),
    ...(pickF    && { pickingMode: pickF }),
    ...(payF     && { paymentMode: payF }),
    ...(myBrands && { myBrands: true }),
  };

  const { data: result, isLoading, isError, refetch } = useQuery<Paginated<Brand>>({
    enabled: dq === q.trim(),
    queryKey: ['brands', params],
    queryFn: () => brandsApi.list(params).then(r => r.data),
  });

  const brands = result?.data ?? [];
  const total  = result?.total ?? 0;
  // Linking the last unlinked brand on a page may remove that entire page.
  useEffect(() => {
    if (!result || isError || dq !== q.trim()) return;
    const lastPage = Math.max(1, Math.ceil(result.total / LIMIT));
    if (page <= lastPage) return;
    const next = new URLSearchParams(searchParams);
    if (lastPage === 1) next.delete('page');
    else next.set('page', String(lastPage));
    setSearchParams(next, { replace: true });
  }, [page, result, isError, dq, q, searchParams, setSearchParams]);

  const resetForm = () => setForm({
    brandId: '', brandName: '', category: '', country: 'MX', kaType: 'KA',
    menuIntegration: '', pickingMode: '', paymentMode: '',
    application: null, fetchStores: false, webhookIds: [],
  });
  const closeCreate = () => {
    if (saving) return;
    setOpen(false);
    resetForm();
    setErr('');
  };

  const toggleWebhook = (id: string) =>
    setForm(f => ({
      ...f,
      webhookIds: f.webhookIds.includes(id) ? f.webhookIds.filter(w => w !== id) : [...f.webhookIds, id],
    }));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true); setErr(''); setFetchIssue(null);
    try {
      const payload = {
        brandId: form.brandId,
        brandName: form.brandName,
        country: form.country,
        kaType: form.kaType,
        ...(form.category        && { category: form.category }),
        ...(form.menuIntegration && { menuIntegration: form.menuIntegration }),
        ...(form.pickingMode     && { pickingMode: form.pickingMode }),
        ...(form.paymentMode     && { paymentMode: form.paymentMode }),
        ...(form.application     && { applicationId: form.application.id }),
        ...(form.webhookIds.length && { webhookIds: form.webhookIds }),
      };
      const { data: created } = await brandsApi.create(payload);
      qc.invalidateQueries({ queryKey: ['brands'] });
      if (fetchId) {
        try {
          const job = await brandStoreFetchApi.start(created.id, fetchId);
          qc.setQueryData(['brand-store-fetch', created.id, fetchId], job);
          nav('/brands/' + created.id);
        } catch {
          // The brand is already saved. A retry must only start the store job.
          setFetchIssue({ id: created.id, brandName: created.brandName });
        }
      }
      setOpen(false);
      resetForm();
    } catch (ex: unknown) {
      const e2 = ex as { response?: { data?: { message?: string } } };
      setErr(Array.isArray(e2.response?.data?.message) ? (e2.response!.data!.message as unknown as string[]).join(', ') : (e2.response?.data?.message ?? 'Error'));
    } finally { setSaving(false); }
  };

  const filters = [
    { key: 'country', value: countryF, options: COUNTRIES, label: t('pages.brandsList.colCountry'), all: t('pages.brandsList.allCountries') },
    { key: 'kaType', value: kaF, options: KA_TYPES, label: t('pages.brandsList.colType'), all: t('pages.brandsList.allTypes') },
    { key: 'application', value: applicationF, options: APP_LINKS, label: copy.application, all: copy.all },
    { key: 'menuIntegration', value: menuF, options: MENU_INTEGRATIONS, label: t('pages.brandsList.colMenu'), all: t('pages.brandsList.allMenus') },
    { key: 'pickingMode', value: pickF, options: PICKING_MODES, label: t('pages.brandsList.colPicking'), all: t('pages.brandsList.allPickingModes') },
    { key: 'paymentMode', value: payF, options: PAYMENT_MODES, label: t('pages.brandsList.colPayment'), all: t('pages.brandsList.allPayments') },
  ];
  function optionLabel(key: string, value: string) {
    if (key === 'application' && (value === 'missing' || value === 'linked')) return copy[value];
    return key === 'country' ? regionNames.of(value) ?? value : displayValue(value);
  }
  function renderFilter(key: string) {
    const filter = filters.find(item => item.key === key)!;
    return <label className={key === 'application' ? 'brand-application-filter' : undefined}><span>{filter.label}</span>
      <select className="form-select" name={key} value={filter.value} onChange={event => changeFilter(key, event.target.value)}>
        <option value="">{filter.all}</option>
        {filter.options.map(value => <option key={value} value={value}>
          {optionLabel(key, value)}
        </option>)}
      </select>
    </label>;
  }
  const anyFilter = Boolean(q || myBrands || filters.some(f => f.value));
  const advancedCount = [menuF, pickF, payF].filter(Boolean).length;
  const loading = isLoading || dq !== q.trim();


  return (
    <>
      <Topbar breadcrumb={[{ label: t('nav.brands') }]} />
      <main className="main-content brand-directory">
        <div className="page-header">
          <div className="page-header-info">
            <h1>{t('pages.brandsList.title')}</h1>
            <p aria-live="polite">{loading ? t('common.loading') : isError ? '—' : t(anyFilter ? 'pages.brandsList.subtitleFiltered' : 'pages.brandsList.subtitle', { total: total.toLocaleString(locale) })}</p>
          </div>
          <div className="page-actions">
            {isBpo && (
              <button
                className={`btn ${myBrands ? 'btn-primary' : 'btn-ghost'}`}
                aria-pressed={myBrands}
                onClick={() => changeFilter('myBrands', myBrands ? '' : '1')}
              >
                {t('pages.brandsList.myBrands')}
              </button>
            )}
            {canCreateBrand && (
              <button className="btn btn-primary" onClick={() => setOpen(true)}>
                <PlusIcon /> {t('pages.brandsList.newBrand')}
              </button>
            )}
          </div>
        </div>

        {fetchIssue && <div role="alert" className="brand-fetch-notice is-warning">
          <div><Link to={'/brands/' + fetchIssue.id}>{fetchIssue.brandName}</Link><span>{copy.saved}</span></div>
          <button className="btn btn-ghost btn-sm" onClick={() => setFetchIssue(null)}>{t('common.close')}</button>
        </div>}
        <section className="brand-directory-panel" aria-label={t('pages.brandsList.title')}>
          <div className="brand-directory-toolbar">
            <label className="brand-search-field">
              <span>{t('common.search')}</span>
              <span className="brand-search-input"><SearchIcon /><input type="search" placeholder={t('pages.brandsList.searchPlaceholder')}
                value={q} onChange={event => changeFilter('q', event.target.value)} /></span>
            </label>
            {renderFilter('country')}
            {renderFilter('kaType')}
            {renderFilter('application')}
            <button type="button" className="btn btn-ghost brand-filter-toggle" aria-expanded={expanded}
              aria-controls="brand-advanced-filters" onClick={() => setExpanded(value => !value)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M3 7h10m5 0h3M3 17h3m5 0h10"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>
              </svg>{copy.filters}{advancedCount > 0 && <b>{advancedCount}</b>}
            </button>
          </div>
          <div id="brand-advanced-filters" className="brand-directory-advanced" hidden={!expanded}>
            {renderFilter('menuIntegration')}{renderFilter('pickingMode')}{renderFilter('paymentMode')}
          </div>
          {anyFilter && <div className="brand-directory-applied">
            {filters.filter(f => f.value).map(f => {
              const label = (f.key === 'application' ? '' : f.label + ' · ') + optionLabel(f.key, f.value);
              return <button key={f.key} type="button" className="brand-filter-chip"
                aria-label={t('pages.brandsList.clearFilters') + ' · ' + label}
                onClick={() => changeFilter(f.key, '')}>{label} <XIcon /></button>;
            })}
            <button type="button" className="brand-clear" onClick={() => setSearchParams({}, { replace: true })}>{t('pages.brandsList.clearFilters')}</button>
          </div>}
          <div className="brand-table-scroll" aria-busy={loading}>
            <table>
              <thead><tr>
                {headers.map(key => <th key={key} scope="col">{t('pages.brandsList.' + key)}</th>)}
              </tr></thead>
              <tbody>
                {loading && <tr><td colSpan={8} className="brand-state">{t('common.loading')}</td></tr>}
                {!loading && isError && <tr><td colSpan={8} className="brand-state" role="alert">
                  {copy.error} <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refetch()}>{t('pages.taskDetail.retry')}</button>
                </td></tr>}
                {!loading && !isError && brands.length === 0 && <tr><td colSpan={8} className="brand-state">
                  <strong>{t('pages.brandsList.noBrandsFound')}</strong>
                  {anyFilter && <p>{t('pages.brandsList.noBrandsHint')}</p>}
                </td></tr>}
                {!loading && !isError && brands.map(b => <tr key={b.id} className="brand-directory-row" onClick={() => nav('/brands/' + b.id)}>
                  <td className="brand-identity">
                    <Link to={'/brands/' + b.id} onClick={event => event.stopPropagation()}>{b.brandName}</Link>
                    <small>{b.brandId}{!b.application && <span className="brand-app-missing">{copy.missingBadge}</span>}</small>
                  </td>
                  <td data-label={t('pages.brandsList.colCountry')}>{regionNames.of(b.country) ?? b.country}</td>
                  <td data-label={t('pages.brandsList.colType')}><span className="brand-tier" style={KA_STYLE[b.kaType]}>{b.kaType}</span></td>
                  <td data-label={t('pages.brandsList.colMenu')}>{displayValue(b.menuIntegration)}</td>
                  <td data-label={t('pages.brandsList.colPicking')}>{displayValue(b.pickingMode)}</td>
                  <td data-label={t('pages.brandsList.colPayment')}>{displayValue(b.paymentMode)}</td>
                  <td data-label={t('pages.brandsList.colOp')}>{b.owner?.name || '—'}</td>
                  <td className="brand-shop-count" data-label={t('pages.brandsList.colShops')}>{(b._count?.shops ?? 0).toLocaleString(locale)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          {result && !loading && !isError && <Paginator page={page} total={total} limit={LIMIT} onChange={p => changeFilter('page', String(p))} />}
        </section>


      </main>

      {open && (
        <Modal title={t('pages.brandsList.modalTitle')} onClose={closeCreate}
          footer={<>
            <button className="btn btn-ghost" disabled={saving} onClick={closeCreate}>{t('common.cancel')}</button>
            <button className="btn btn-primary" type="submit" form="brand-create-form" disabled={saving}>
              {saving ? t('pages.brandsList.creating') : fetchId ? copy.createFetch : t('pages.brandsList.createBrand')}
            </button>
          </>}
        >
          {err && <div className="error-banner">{err}</div>}
          <form onSubmit={handleCreate} id="brand-create-form">
            <fieldset className="brand-create-fields" disabled={saving}>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.brandIdLabel')} <span style={{ color: 'var(--red)' }}>*</span></label>
                <input className="form-input" placeholder="BRAND-MX-001" value={form.brandId}
                  onChange={e => setForm(f => ({ ...f, brandId: e.target.value }))} required autoFocus />
              </div>
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.brandNameLabel')} <span style={{ color: 'var(--red)' }}>*</span></label>
                <input className="form-input" placeholder="KFC Mexico" value={form.brandName}
                  onChange={e => setForm(f => ({ ...f, brandName: e.target.value }))} required />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.countryLabel')} <span style={{ color: 'var(--red)' }}>*</span></label>
                <select className="form-select" value={form.country}
                  onChange={e => setForm(f => ({ ...f, country: e.target.value as Country, application: null, fetchStores: false }))}>
                  {COUNTRIES.map(c => <option key={c} value={c}>{COUNTRY_EMOJI[c]} {c}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.kaTypeLabel')} <span style={{ color: 'var(--red)' }}>*</span></label>
                <select className="form-select" value={form.kaType} onChange={e => setForm(f => ({ ...f, kaType: e.target.value as KaType }))}>
                  {KA_TYPES.map(k => <option key={k} value={k}>{k}</option>)}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">{t('pages.brandDetail.categoryLabel')}</label>
              <select className="form-select" value={form.category}
                onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                <option value="">—</option>
                {bizCategories.filter(c => c.active).map(c => (
                  <option key={c.id} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>

            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', margin: '12px 0 8px' }}>
              {t('pages.brandsList.integrationsSection')}
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.menuLabel')}</label>
                <select className="form-select" value={form.menuIntegration}
                  onChange={e => setForm(f => ({ ...f, menuIntegration: e.target.value as MenuIntegration | '' }))}>
                  <option value="">—</option>
                  {MENU_INTEGRATIONS.map(m => <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.pickingModeLabel')}</label>
                <select className="form-select" value={form.pickingMode}
                  onChange={e => setForm(f => ({ ...f, pickingMode: e.target.value as PickingMode | '' }))}>
                  <option value="">—</option>
                  {PICKING_MODES.map(p => <option key={p} value={p}>{p.replace(/_/g, ' ')}</option>)}
                </select>
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">{t('pages.brandsList.paymentModeLabel')}</label>
              <select className="form-select" value={form.paymentMode}
                onChange={e => setForm(f => ({ ...f, paymentMode: e.target.value as PaymentMode | '' }))}>
                <option value="">—</option>
                {PAYMENT_MODES.map(p => <option key={p} value={p}>{p.replace(/_/g, ' ')}</option>)}
              </select>
            </div>

            <div className="form-group brand-app-body brand-create-app">
              <CreateApplicationPicker key={form.country} country={form.country} selected={form.application}
                onChoose={application => setForm(f => ({ ...f, application, fetchStores: false }))} />
              {canFetch && form.application && <label className={'brand-app-fetch' + (fetchId ? ' is-selected' : '')}>
                <input type="checkbox" checked={form.fetchStores} onChange={event => setForm(f => ({ ...f, fetchStores: event.target.checked }))} />
                <span><strong>{appCopy.fetch}</strong><small>{appCopy.help}</small>{local && <small>{appCopy.local}</small>}</span>
              </label>}
            </div>

            {allWebhooks.length > 0 && (
              <div className="form-group">
                <label className="form-label">{t('pages.brandsList.webhooksLabel')}</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  {allWebhooks.map(w => (
                    <label key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.83rem' }}>
                      <input type="checkbox" checked={form.webhookIds.includes(w.id)} onChange={() => toggleWebhook(w.id)} />
                      <span>{w.name}</span>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '1px 6px', borderRadius: 999,
                        background: w.isAlerts ? 'var(--red-bg)' : 'var(--green-bg)',
                        color: w.isAlerts ? 'var(--red-text)' : 'var(--green-text)' }}>
                        {w.isAlerts ? 'alerts' : 'events'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            </fieldset>
          </form>
        </Modal>
      )}
    </>
  );
}
