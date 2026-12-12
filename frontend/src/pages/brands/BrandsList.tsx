import { useState, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Topbar from '../../components/layout/Topbar';
import Modal from '../../components/ui/Modal';
import Paginator from '../../components/ui/Paginator';
import { brandsApi, applicationsApi, webhooksApi, appConfigApi } from '../../api';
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
  en: { filters: 'More filters', error: 'Could not load brands.' },
  es: { filters: 'Más filtros', error: 'No se pudieron cargar las marcas.' },
  'zh-CN': { filters: '更多筛选', error: '无法加载品牌。' },
};
const headers = ['colBrand', 'colCountry', 'colType', 'colMenu', 'colPicking', 'colPayment', 'colOp', 'colShops'];
function displayValue(value?: string | null) {
  if (!value) return '—';
  return value.replace(/_/g, ' ').replace(/\b(api|sftp|bapp|dapp|qr)\b/gi, part => part.toUpperCase());
}
function selectedValue<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return options.find(option => option === value) ?? '';
}


export default function BrandsList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { account } = useAuth();
  const t = useT();
  const isBpo = account?.roles.includes('bpo') && !account?.roles.includes('admin') && !account?.roles.includes('super_admin');
  const canCreateBrand = hasPermission(account, 'brands.create');
  const [open, setOpen] = useState(false);
  const { lang } = useLang();
  const locale = intlLocaleForLang(lang);
  const regionNames = useMemo(() => new Intl.DisplayNames(locale, { type: 'region' }), [locale]);
  const copy = directoryCopy[lang];
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') ?? '';
  const [dq, setDq] = useState(q.trim());
  const [expanded, setExpanded] = useState(false);
  const rawPage = Number(searchParams.get('page'));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage < 1000000 ? rawPage : 1;
  const myBrands = Boolean(isBpo && searchParams.get('myBrands') === '1');
  const countryF = selectedValue(searchParams.get('country'), COUNTRIES);
  const kaF = selectedValue(searchParams.get('kaType'), KA_TYPES);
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
  const [form, setForm] = useState({
    brandId: '', brandName: '', category: '',
    country: 'MX' as Country,
    kaType: 'KA' as KaType,
    menuIntegration: '' as MenuIntegration | '',
    pickingMode: '' as PickingMode | '',
    paymentMode: '' as PaymentMode | '',
    applicationId: '',
    webhookIds: [] as string[],
  });

  const { data: bizCategories = [] } = useQuery<AppConfigOption[]>({
    queryKey: ['app-config', 'biz_category'],
    queryFn: () => appConfigApi.byCategory('biz_category').then(r => r.data as AppConfigOption[]),
    enabled: open,
  });

  const { data: applications = [] } = useQuery<Application[]>({
    queryKey: ['applications', { limit: 100 }],
    queryFn: () => applicationsApi.list({ limit: 100 }).then(r => (r.data as { data: Application[] }).data),
    enabled: open,
  });
  const { data: allWebhooks = [] } = useQuery<Webhook[]>({
    queryKey: ['webhooks'],
    queryFn: () => webhooksApi.list().then(r => r.data),
    enabled: open,
  });

  const appsForCountry = applications.filter(a => a.country === form.country);

  const params = {
    page, limit: LIMIT,
    ...(dq       && { q: dq }),
    ...(countryF && { country: countryF }),
    ...(kaF      && { kaType: kaF }),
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

  const resetForm = () => setForm({
    brandId: '', brandName: '', category: '', country: 'MX', kaType: 'KA',
    menuIntegration: '', pickingMode: '', paymentMode: '',
    applicationId: '', webhookIds: [],
  });

  const toggleWebhook = (id: string) =>
    setForm(f => ({
      ...f,
      webhookIds: f.webhookIds.includes(id) ? f.webhookIds.filter(w => w !== id) : [...f.webhookIds, id],
    }));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving(true); setErr('');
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
        ...(form.applicationId   && { applicationId: form.applicationId }),
        ...(form.webhookIds.length && { webhookIds: form.webhookIds }),
      };
      await brandsApi.create(payload);
      qc.invalidateQueries({ queryKey: ['brands'] });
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
    { key: 'menuIntegration', value: menuF, options: MENU_INTEGRATIONS, label: t('pages.brandsList.colMenu'), all: t('pages.brandsList.allMenus') },
    { key: 'pickingMode', value: pickF, options: PICKING_MODES, label: t('pages.brandsList.colPicking'), all: t('pages.brandsList.allPickingModes') },
    { key: 'paymentMode', value: payF, options: PAYMENT_MODES, label: t('pages.brandsList.colPayment'), all: t('pages.brandsList.allPayments') },
  ];
  function renderFilter(key: string) {
    const filter = filters.find(item => item.key === key)!;
    return <label><span>{filter.label}</span>
      <select className="form-select" value={filter.value} onChange={event => changeFilter(key, event.target.value)}>
        <option value="">{filter.all}</option>
        {filter.options.map(value => <option key={value} value={value}>
          {key === 'country' ? regionNames.of(value) : displayValue(value)}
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

        <section className="brand-directory-panel" aria-label={t('pages.brandsList.title')}>
          <div className="brand-directory-toolbar">
            <label className="brand-search-field">
              <span>{t('common.search')}</span>
              <span className="brand-search-input"><SearchIcon /><input type="search" placeholder={t('pages.brandsList.searchPlaceholder')}
                value={q} onChange={event => changeFilter('q', event.target.value)} /></span>
            </label>
            {renderFilter('country')}
            {renderFilter('kaType')}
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
            {filters.filter(f => f.value).map(f => <button key={f.key} type="button" className="brand-filter-chip"
              aria-label={t('pages.brandsList.clearFilters') + ' · ' + f.label + ' · ' + displayValue(f.value)}
              onClick={() => changeFilter(f.key, '')}>{f.label} · {displayValue(f.value)} <XIcon /></button>)}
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
                    <small>{b.brandId}</small>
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
        <Modal title={t('pages.brandsList.modalTitle')} onClose={() => { setOpen(false); resetForm(); setErr(''); }}
          footer={<>
            <button className="btn btn-ghost" onClick={() => { setOpen(false); resetForm(); setErr(''); }}>{t('common.cancel')}</button>
            <button className="btn btn-primary" onClick={handleCreate} disabled={saving}>
              {saving ? t('pages.brandsList.creating') : t('pages.brandsList.createBrand')}
            </button>
          </>}
        >
          {err && <div className="error-banner">{err}</div>}
          <form onSubmit={handleCreate}>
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
                  onChange={e => setForm(f => ({ ...f, country: e.target.value as Country, applicationId: '' }))}>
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

            <div className="form-group">
              <label className="form-label">{t('pages.brandsList.applicationLabel')}</label>
              <select className="form-select" value={form.applicationId}
                onChange={e => setForm(f => ({ ...f, applicationId: e.target.value }))}>
                <option value="">{t('pages.brandsList.applicationNone')}</option>
                {appsForCountry.map(a => (
                  <option key={a.id} value={a.id}>{a.appName} ({a.appId})</option>
                ))}
              </select>
              {appsForCountry.length === 0 && (
                <p className="form-hint">
                  {t('pages.brandsList.noAppsForCountry').replace('{country}', `${COUNTRY_EMOJI[form.country]} ${form.country}`)}{' '}
                  <a href="/applications" target="_blank" rel="noreferrer" style={{ color: 'var(--link)' }}>{t('pages.brandsList.createOneArrow')}</a>
                </p>
              )}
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
          </form>
        </Modal>
      )}
    </>
  );
}
