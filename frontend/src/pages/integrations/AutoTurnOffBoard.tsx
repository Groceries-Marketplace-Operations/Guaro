import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Modal from '../../components/ui/Modal';
import { intlLocaleForLang, type Lang } from '../../i18n';
import type { AutoTurnOffPool, AutoTurnOffRule } from '../../types';
import './AutoTurnOffBoard.css';

type Rule = AutoTurnOffRule & {
  upcGroups?: { name: string; responsibleName: string; upcs: string[]; active: boolean }[] | null;
};
type Pool = AutoTurnOffPool;
type Labels = Record<'title' | 'country' | 'newPool' | 'editPool' | 'newRule' | 'addRule' | 'brand' |
  'edit' | 'remove' | 'history' | 'run' | 'stop' | 'active' | 'inactive' | 'status' | 'schedule' | 'noEnd' |
  'startsAt' | 'endsAt' | 'last' | 'next' | 'never' | 'createdBy' | 'updatedBy' | 'previousPage' |
  'nextPage' | 'clear' | 'poolPaused' | 'pausedByPool' | 'frequencyHelp' | 'catalogOnly' | 'noPools' |
  'loading' | 'noWebhook' | 'shopResults' | 'partialShops' | 'failedShops' | 'fullShops' |
  'itemUpdates' | 'itemFailures' | 'scheduledStatus' | 'cancel' | 'stockValue', string>;

interface Props {
  pools: Pool[];
  lang: Lang;
  copy: Labels;
  policy?: ReactNode;
  canConfigure: boolean;
  canExecute: boolean;
  loading: boolean;
  refreshing: boolean;
  updated: number;
  error: string;
  busyId: string | null;
  refresh: () => void;
  addRule: (poolId: string) => void;
  addPool: () => void;
  editPool: (pool: Pool) => void;
  editRule: (rule: Rule) => void;
  togglePool: (pool: Pool) => void;
  toggleRule: (rule: Rule) => void;
  deletePool: (pool: Pool) => void;
  deleteRule: (rule: Rule) => void;
  run: (rule: Rule) => void;
  stop: (rule: Rule) => void;
  history: (id: string) => void;
  results: (id: string) => void;
  schedule: (rule: Rule, lang: Lang) => string;
  status: (status: string, lang: Lang) => string;
}

const icons = {
  rules: 'M4 5h16v4H4z M4 15h16v4H4z M7 7h.1 M7 17h.1',
  active: 'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9 M8 12l3 3 5-6',
  running: 'M3 12h4l3-8 4 16 3-8h4',
  issues: 'M10.2 4a2 2 0 0 1 3.6 0l8 14a2 2 0 0 1-1.8 3H4a2 2 0 0 1-1.8-3z M12 9v5 M12 17h.01',
  paused: 'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9 M10 9v6 M14 9v6',
  pools: 'm3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  search: 'M17 10A7 7 0 1 1 3 10a7 7 0 0 1 14 0 M15 15l6 6',
  refresh: 'M20 5v5h-5 M20 10a8 8 0 1 0-.6 6',
  plus: 'M12 5v14 M5 12h14',
  down: 'm6 9 6 6 6-6', right: 'm9 6 6 6-6 6', left: 'm15 6-6 6 6 6',
  sort: 'M8 20V4L4 8 M16 4v16l4-4',
  filter: 'M3 7h5m4 0h9M8 5h4v4H8zM3 17h10m4 0h4m-8-2h4v4h-4z',
  edit: 'M15 5l4 4 M4 20l4-1L21 6l-3-3L5 16z',
  play: 'M7 4v16l13-8z', stop: 'M5 5h14v14H5z',
  help: 'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9 M9.5 9a2.6 2.6 0 1 1 4 2.3Q12 12 12 14 M12 17h.01',
  close: 'm6 6 12 12M6 18 18 6',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

const words = {
  rules: ['Reglas', 'Rules', '规则'], pools: ['Pools', 'Pools', '规则池'],
  active: ['Activas', 'Active', '已启用'], running: ['En curso', 'In progress', '执行中'],
  paused: ['Pausadas', 'Paused', '已暂停'], issues: ['Con incidencias', 'With issues', '有异常'],
  issueHint: ['Reglas habilitadas con último resultado parcial o fallido', 'Enabled rules with a partial or failed latest run', '最近执行部分成功或失败的已启用规则'],
  search: ['Buscar regla, marca, responsable, shop ID o UPC', 'Search rule, brand, owner, shop ID or UPC', '搜索规则、品牌、负责人、门店 ID 或 UPC'],
  country: ['Todos los países', 'All countries', '所有国家'], pool: ['Todos los pools', 'All pools', '所有规则池'],
  brands: ['Marcas', 'Brands', '品牌'], shops: ['Tiendas', 'Stores', '门店'],
  scope: ['Cobertura activa', 'Active coverage', '生效范围'], owners: ['Responsables', 'Owners', '负责人'],
  searchPool: ['Buscar pool o webhook', 'Search pool or webhook', '搜索规则池或 Webhook'],
  allBrands: ['Todas las marcas', 'All brands', '所有品牌'], allPeople: ['Todos los responsables', 'All owners', '所有负责人'],
  allRuns: ['Cualquier resultado', 'All results', '所有结果'], allStock: ['Todo el stock', 'Any stock', '所有库存'],
  off: ['Apagado', 'Off', '下架'], positive: ['Stock positivo', 'Positive stock', '正库存'],
  filters: ['Filtros', 'Filters', '筛选'], reset: ['Limpiar filtros', 'Clear filters', '清除筛选'],
  rule: ['Regla', 'Rule', '规则'], latest: ['Última ejecución', 'Latest run', '最近执行'],
  next: ['Próxima ejecución', 'Next run', '下次执行'], actions: ['Acciones', 'Actions', '操作'],
  empty: ['No hay coincidencias', 'No matches found', '未找到匹配项'],
  none: ['Sin ejecuciones', 'No runs yet', '尚未执行'], help: ['Cómo funciona', 'How it works', '使用说明'],
  refresh: ['Actualizar', 'Refresh', '刷新'], error: ['No se pudieron actualizar las reglas.', 'Could not refresh rules.', '无法刷新规则。'],
  manage: ['Administrar pools', 'Manage pools', '管理规则池'],
  pick: ['Elige un pool para la regla', 'Choose a pool for this rule', '选择规则池'],
  rows: ['Filas', 'Rows', '行数'], of: ['de', 'of', '/'], pause: ['Pausar', 'Pause', '暂停'], enable: ['Activar', 'Enable', '启用'],
  group: ['Grupos de UPC', 'UPC groups', 'UPC 分组'], open: ['Ver detalle', 'View details', '查看详情'],
  now: ['Pendiente', 'Due', '待执行'], scheduled: ['Programadas', 'Scheduled', '已计划'],
  enabled: ['Activa', 'Active', '已启用'], combinations: ['combinaciones de tienda y UPC', 'store and UPC combinations', '门店与 UPC 组合'],
  expired: ['Finalizada', 'Ended', '已结束'],
  changed: ['La regla o su ejecución cambió. Cierra esta ventana y revisa el estado actual.', 'The rule or run changed. Close this window and check the latest status.', '规则或执行已更改，请关闭窗口并检查最新状态。'],
  original: ['Lista original', 'Original list', '原始列表'], onHold: ['Pausada', 'Paused', '已暂停'],
  confirmed: ['confirmados', 'confirmed', '已确认'], submitted: ['enviados', 'submitted', '已提交'],
  failed: ['fallidos', 'failed', '失败'], execution: ['Envío', 'Submission', '提交'],
  config: ['Configuración', 'Configuration', '配置'], warning: ['Se desactivará la regla y se detendrá la ejecución.', 'This stops the run and disables the rule.', '将停止执行并禁用规则。'],
  current: ['Actualizado', 'Updated', '更新时间'], order: ['Ordenar por', 'Sort by', '排序'],
};
type Tab = 'rules' | 'active' | 'running' | 'issues' | 'paused';
type Sort = 'rule' | 'shops' | 'upcs' | 'next' | 'latest' | 'pool';
const tabs: Tab[] = ['rules', 'active', 'running', 'issues', 'paused'];
const initial = { query: '', country: '', pool: '', owner: '', brand: '', result: '', stock: '' };
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const current = (value?: string) => value === 'pending' || value === 'running';

function entry(pool: Pool, rule: Rule, now: number) {
  const run = rule.executions?.[0];
  const groups = rule.upcGroups?.length ? rule.upcGroups : [{
    name: '', active: true, upcs: rule.upcs, responsibleName: rule.createdBy?.name || rule.createdBy?.email || '',
  }];
  const owners = [...new Set(groups.map(group => group.responsibleName).filter(Boolean))];
  const expired = !!rule.endsAt && Date.parse(rule.endsAt) <= now;
  const paused = !pool.active || !rule.active || expired;
  const active = !paused && Date.parse(rule.startsAt) <= now;
  const running = current(run?.status);
  const issues = !paused && (run?.status === 'partial_success' || run?.status === 'failed');
  const search = normalize([rule.name, rule.brand.brandName, rule.brand.brandId, pool.name, pool.country,
    rule.createdBy?.name, rule.updatedBy?.name, ...owners, ...groups.map(g => g.name)].join(' '));
  return { rule, pool, groups, owners, run, active, paused, running, issues, expired, search };
}
type Entry = ReturnType<typeof entry>;
function matches(row: Entry, query: string) {
  return !query || row.search.includes(query) || row.rule.shopIds.some(id => id.includes(query))
    || row.groups.some(group => group.upcs.some(code => code.toLowerCase().includes(query)));
}
function distinct(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function AutoTurnOffBoard(props: Props) {
  const { pools, copy, lang, canConfigure, canExecute, busyId } = props;
  const locale = intlLocaleForLang(lang);
  const tr = (key: keyof typeof words) => words[key][lang === 'es' ? 0 : lang === 'zh-CN' ? 2 : 1];
  const number = (value: number) => value.toLocaleString(locale);
  const date = (value?: string) => value ? new Date(value).toLocaleString(locale, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }) : '—';
  const [filters, setFilters] = useState(initial);
  const [tab, setTab] = useState<Tab>('rules');
  const [sort, setSort] = useState<{ key: Sort; direction: 1 | -1 }>({ key: 'rule', direction: 1 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const table = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [dialog, setDialog] = useState<'pools' | 'pick' | 'help' | null>(null);
  const [poolQuery, setPoolQuery] = useState('');
  const [confirm, setConfirm] = useState<{ row: Entry; action: 'run' | 'stop' } | null>(null);
  const records = useMemo(() => {
    const now = props.updated;
    return pools.flatMap(pool => pool.rules.map(rule => entry(pool, rule, now)));
  }, [pools, props.updated]);
  const coverage = useMemo(() => {
    const live = records.filter(row => row.active);
    return {
      shops: new Set(live.flatMap(({ rule }) => rule.shopIds)).size,
      upcs: new Set(live.flatMap(({ rule }) => rule.upcs)).size,
      brands: new Set(live.map(({ rule }) => rule.brandId)).size,
    };
  }, [records]);
  const people = distinct(records.flatMap(row => row.owners));
  const brands = distinct(records.map(row => row.rule.brand.brandName));
  const countries = distinct(pools.map(pool => pool.country));
  const choices = pools.filter(pool => !filters.country || pool.country === filters.country);
  const query = normalize(filters.query);
  const filtered = records.filter(row =>
    (!filters.country || filters.country === row.pool.country) && (!filters.pool || row.pool.id === filters.pool)
    && (!filters.brand || row.rule.brand.brandName === filters.brand)
    && (!filters.owner || row.owners.includes(filters.owner))
    && (!filters.result || (row.run?.status ?? 'none') === filters.result)
    && (!filters.stock || (filters.stock === 'zero' ? row.rule.stockValue === 0 : row.rule.stockValue > 0))
    && matches(row, query));
  const getValue = (row: Entry) => {
    switch (sort.key) {
      case 'shops': return row.rule.shopIds.length;
      case 'upcs': return row.rule.upcs.length;
      case 'pool': return row.pool.name;
      case 'next': return row.paused ? null : Date.parse(row.rule.nextRunAt);
      case 'latest': return row.run?.startedAt ? Date.parse(row.run.startedAt) : null;
      default: return row.rule.name;
    }
  };
  const rows = filtered.filter(row => tab === 'rules' || row[tab]).sort((a,b) => {
    const x = getValue(a), y = getValue(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const delta = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), locale, { numeric: true });
    return delta * sort.direction || a.rule.name.localeCompare(b.rule.name);
  });
  const pages = Math.max(1, Math.ceil(rows.length / limit));
  const position = Math.min(page, pages);
  useEffect(() => {
    const container = table.current;
    if (!container) return;
    container.scrollTop = 0;
    if (container.getBoundingClientRect().bottom < 0) container.scrollIntoView({ block: 'start' });
  }, [filters, tab, sort, position, limit]);
  const latest = confirm && records.find(item => item.rule.id === confirm.row.rule.id);
  const changed = !!confirm && (!latest || latest.rule.updatedAt !== confirm.row.rule.updatedAt
    || latest.run?.id !== confirm.row.run?.id || latest.running !== confirm.row.running);
  const start = (position - 1) * limit;
  const visible = rows.slice(start, start + limit);
  const change = (values: Partial<typeof initial>) => {
    setFilters(prev => ({ ...prev, ...values })); setPage(1); setExpanded('');
  };
  const reset = () => { change(initial); setTab('rules'); };
  const extra = [filters.owner,filters.brand,filters.stock,filters.result].filter(Boolean).length;
  const pickRule = () => {
    if (filters.pool) props.addRule(filters.pool);
    else if (choices.length === 1) props.addRule(choices[0].id);
    else { setPoolQuery(''); setDialog('pick'); }
  };
  const setOrder = (key: Sort) => {
    setSort({ key, direction: sort.key === key ? (sort.direction === 1 ? -1 : 1)
      : key === 'shops' || key === 'upcs' || key === 'latest' ? -1 : 1 });
    setPage(1);
  };
  const heading = (key: Sort, label: string) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.direction === 1 ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => setOrder(key)} title={tr('order') + ' ' + label}>
        {label}<Icon name={sort.key === key ? 'down' : 'sort'} />
      </button>
    </th>
  );
  const poolMatches = (dialog === 'pick' ? choices : pools).filter(pool =>
    normalize([pool.name, pool.country, pool.webhook?.name].join(' ')).includes(normalize(poolQuery)));
  const choosePoolAction = (action: () => void) => { setDialog(null); action(); };
  const header = (
    <header className="ato-header">
      <div>
        <h1>{copy.title}</h1>
        <div className="ato-meta">
          {tr('scope')} <b>{number(coverage.shops)}</b> {tr('shops').toLocaleLowerCase(locale)}
          <i/><b>{number(coverage.upcs)}</b> UPC <i/><b>{number(coverage.brands)}</b> {tr('brands').toLocaleLowerCase(locale)}
        </div>
      </div>
      <div className="ato-controls">
        <button className="ato-icon" title={tr('help')} aria-label={tr('help')} onClick={() => setDialog('help')}><Icon name="help"/></button>
        {props.policy}
        <button className="btn btn-ghost" onClick={() => { setPoolQuery(''); setDialog('pools'); }}><Icon name="pools"/>{tr('pools')} ({pools.length})</button>
        {canConfigure && <button className="btn btn-primary" disabled={props.loading} onClick={pools.length ? pickRule : props.addPool}>
          <Icon name="plus"/>{pools.length ? copy.newRule : copy.newPool}
        </button>}
      </div>
    </header>
  );
  const details = (row: Entry) => {
    const { rule, pool, run, groups, running } = row;
    return <div className="ato-info">
      <section>
        <h3>{tr('config')}</h3>
        <p><b>{pool.country} · {pool.name}</b></p>
        <p>{number(rule.shopIds.length)} × {number(rule.upcs.length)} · {number(rule.shopIds.length * rule.upcs.length)} {tr('combinations')}</p>
        <p>{props.schedule(rule, lang)} · {rule.stockEndpoint} · Stock {rule.stockValue}</p>
        <p>{copy.startsAt} · {date(rule.startsAt)}</p>
        <p>{copy.endsAt} · {rule.endsAt ? date(rule.endsAt) : copy.noEnd}</p>
        <p>{copy.createdBy} · {rule.createdBy?.name || rule.createdBy?.email} · {date(rule.createdAt)}</p>
        <p>{copy.updatedBy} · {rule.updatedBy?.name || rule.updatedBy?.email} · {date(rule.updatedAt)}</p>
        {!pool.active && <p className="ato-warn">{copy.poolPaused}</p>}
      </section>
      <section>
        <h3>{tr('group')} · {groups.length}</h3>
        <div className="ato-groups">{groups.map((g, i) =>
          <div key={i}>
            <b>{g.name || tr('original')} · {number(g.upcs.length)} UPC</b>
            <p>{g.responsibleName}{!g.active && ' · ' + copy.inactive}</p>
          </div>)}</div>
      </section>
      <section>
        <h3>{tr('latest')}</h3>
        {run ? <>
          <p><b>{props.status(run.status, lang)}</b> · {date(run.startedAt || rule.lastRunAt)}</p>
          {running ? <progress aria-label={tr('running')} max={100} value={run.progressPercent ?? 0}/> : <>
            <p>{number(run.shopsSucceeded)} {copy.fullShops} · {number(run.shopsPartial)} {copy.partialShops} · {number(run.shopsFailed)} {copy.failedShops}</p>
            <p>{number(run.itemsTurnedOff)} {rule.stockEndpoint === 'setStock' ? tr('submitted') : tr('confirmed')} · {number(run.itemsFailed)} {tr('failed')}</p>
          </>}
          {run.errorMessage && <p className="ato-warn">{run.errorMessage}</p>}
          <button className="ato-link" onClick={() => props.results(run.id)}>{copy.shopResults} <Icon name="right"/></button>
        </> : <p>{tr('none')}</p>}
      </section>
      <div className="ato-detail-actions">
        <button className="btn btn-ghost btn-sm" onClick={() => props.history(pool.id)}>{copy.history} · {pool.name}</button>
        {canConfigure && <>
          <button className="btn btn-ghost btn-sm" disabled={busyId === rule.id || (!rule.active && row.expired)} onClick={() => props.toggleRule(rule)}>{rule.active ? tr('pause') : tr('enable')}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => props.editRule(rule)}><Icon name="edit"/>{copy.edit}</button>
          <button className="btn btn-ghost btn-sm ato-danger" disabled={running || busyId === rule.id} onClick={() => props.deleteRule(rule)}>{copy.remove}</button>
        </>}
      </div>
    </div>;
  };
  return <main className="main-content ato">
    {header}
    {props.error && <div className="error-banner" role="alert">{props.error}</div>}
    <div className="ato-overview">
      {tabs.map(key => <button key={key} data-kind={key} aria-pressed={tab === key}
        title={key === 'issues' ? tr('issueHint') : tr(key)} onClick={() => { setPage(1); setTab(key); setExpanded(''); }}>
        <span className="ato-symbol"><Icon name={key}/></span>
        <span className="ato-stat"><span>{tr(key)}</span>
          <strong>{props.loading ? '—' : number(key === 'rules' ? filtered.length : filtered.filter(row => row[key]).length)}</strong>
        </span>
      </button>)}
    </div>
    <section className="ato-panel" aria-label={tr('rules')}>
      <div className="ato-toolbar">
        <label className="ato-search">
          <Icon name="search"/>
          <input type="search" placeholder={tr('search')} aria-label={tr('search')} value={filters.query} onChange={e => change({ query: e.target.value })}/>
        </label>
        <select aria-label={copy.country} value={filters.country} onChange={e => change({ country: e.target.value, pool: '' })}>
          <option value="">{tr('country')}</option>{countries.map(c => <option key={c}>{c}</option>)}
        </select>
        <select aria-label={tr('pools')} value={filters.pool} onChange={e => change({ pool: e.target.value })}>
          <option value="">{tr('pool')}</option>{choices.map(p => <option value={p.id} key={p.id}>{p.name} · {p.country}</option>)}
        </select>
        <button className="btn btn-ghost" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced}>
          <Icon name="filter"/>{tr('filters')}{extra > 0 && ' (' + extra + ')'}
        </button>
        {Object.values(filters).some(Boolean) && <button className="ato-icon" title={tr('reset')} aria-label={tr('reset')} onClick={reset}><Icon name="close"/></button>}
        <button className="ato-icon" disabled={props.refreshing} onClick={props.refresh}
          aria-label={tr('refresh')} title={tr('refresh')}><Icon name="refresh"/></button>
      </div>
      {advanced && <div className="ato-advanced">
        <select aria-label={copy.brand} value={filters.brand} onChange={e => change({ brand: e.target.value })}>
          <option value="">{tr('allBrands')}</option>{brands.map(b => <option key={b}>{b}</option>)}
        </select>
        <select aria-label={tr('owners')} value={filters.owner} onChange={e => change({ owner: e.target.value })}>
          <option value="">{tr('allPeople')}</option>{people.map(person => <option key={person}>{person}</option>)}
        </select>
        <select aria-label={copy.status} value={filters.result} onChange={e => change({ result: e.target.value })}>
          <option value="">{tr('allRuns')}</option>
          {['pending','running','done','partial_success','failed','cancelled','none'].map(status =>
            <option key={status} value={status}>{status === 'none' ? tr('none') : props.status(status, lang)}</option>)}
        </select>
        <select aria-label={copy.stockValue} value={filters.stock} onChange={e => change({ stock: e.target.value })}>
          <option value="">{tr('allStock')}</option>
          <option value="zero">0 · {tr('off')}</option><option value="positive">{tr('positive')}</option>
        </select>
      </div>}
      {props.loading ? <p className="ato-empty">{copy.loading}</p> : !rows.length ?
        <div className="ato-empty"><strong>{pools.length ? tr('empty') : copy.noPools}</strong>
          {(Object.values(filters).some(Boolean) || tab !== 'rules') &&
            <button className="ato-link" onClick={reset}>{tr('reset')}</button>}
        </div> :
        <div ref={table} className="ato-table-wrap">
          <table className="ato-table">
            <colgroup><col/><col/><col/><col/><col/><col/><col/><col/></colgroup>
            <thead><tr>
              {heading('rule', tr('rule'))}{heading('pool', 'Pool')}{heading('shops', tr('shops'))}{heading('upcs', 'UPC')}
              <th scope="col">Stock</th>{heading('next', copy.schedule)}{heading('latest', tr('latest'))}
              <th scope="col">{tr('actions')}</th>
            </tr></thead>
            <tbody>{visible.map(row => {
              const { rule, run, pool, running, active, paused } = row;
              const open = expanded === rule.id;
              const state = row.expired ? tr('expired') : paused ? (!pool.active ? copy.pausedByPool : tr('onHold')) : active ? tr('enabled') : copy.scheduledStatus;
              const skipped = row.expired || Date.parse(rule.startsAt) > props.updated;
              const toggle = () => setExpanded(open ? '' : rule.id);
              return <Fragment key={rule.id}>
                <tr className="ato-line" data-expanded={open}>
                  <td>
                    <button type="button" className="ato-name" onClick={toggle} aria-expanded={open}>
                      <Icon name={open ? 'down' : 'right'}/>
                      <span className="ato-name-text"><strong title={rule.name}>{rule.name}</strong>
                        <small title={rule.brand.brandName}><i className={active ? 'is-active' : paused ? '' : 'is-future'} aria-label={state} title={state}/>
                          <em>{state} · </em>{rule.brand.brandName}</small>
                      </span>
                    </button>
                  </td>
                  <td><span className="ato-pool" title={pool.name}>{pool.name}</span><small>{pool.country}</small></td>
                  <td data-label={tr('shops')}>{number(rule.shopIds.length)}</td>
                  <td data-label="UPC">{number(rule.upcs.length)}</td>
                  <td data-label="Stock"><span className={rule.stockValue === 0 ? 'ato-zero' : 'ato-positive'}>{number(rule.stockValue)}</span></td>
                  <td><span className="ato-cut" title={props.schedule(rule, lang)}>{props.schedule(rule, lang)}</span>
                    <small title={date(rule.nextRunAt)}>{paused ? state : Date.parse(rule.nextRunAt) <= props.updated ?
                      running ? tr('running') : tr('now') : copy.next + ' · ' + date(rule.nextRunAt)}</small>
                  </td>
                  <td>
                    {run ? <button className="ato-outcome" title={copy.shopResults} onClick={() => props.results(run.id)}>
                      <span className={'ato-status is-' + run.status}>{props.status(run.status, lang)}{running && ' · ' + (run.progressPercent ?? 0) + '%'}</span>
                      {running ? <progress aria-label={tr('running')} max={100} value={run.progressPercent ?? 0}/> :
                        <small>{date(run.finishedAt || run.startedAt || rule.lastRunAt)}</small>}
                    </button> : <small>{tr('none')}</small>}
                  </td>
                  <td><div className="ato-controls">
                    {canExecute && <button className={'ato-icon ' + (running ? 'ato-stop' : 'ato-play')} title={running ? copy.stop : copy.run}
                      aria-label={(running ? copy.stop : copy.run) + ' ' + rule.name}
                      disabled={busyId === rule.id || (!running && skipped)} onClick={() => setConfirm({ row, action: running ? 'stop' : 'run' })}>
                      <Icon name={running ? 'stop' : 'play'}/>
                    </button>}
                    {canConfigure && <button className="ato-icon" title={copy.edit} aria-label={copy.edit + ' ' + rule.name}
                      onClick={() => props.editRule(rule)}><Icon name="edit"/></button>}
                    {!canConfigure && !canExecute && <button className="ato-icon" onClick={toggle} aria-label={tr('open')}><Icon name="right"/></button>}
                  </div></td>
                </tr>
                {open && <tr className="ato-expansion"><td colSpan={8}>{details(row)}</td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>}
      <footer className="ato-footer">
        <span aria-live="polite">{rows.length ? number(start + 1) + '–' + number(start + visible.length) : '0'} {tr('of')} {number(rows.length)}</span>
        {props.updated > 0 && <span>{tr('current')} · {new Date(props.updated).toLocaleTimeString(locale, { hour12: false })}</span>}
        <label>{tr('rows')} <select value={limit} onChange={e => { setPage(1); setLimit(Number(e.target.value)); }}>
          {[15,25,50].map(n => <option key={n}>{n}</option>)}
        </select></label>
        <div className="ato-controls">
          <button className="ato-icon" aria-label={copy.previousPage} disabled={position <= 1} onClick={() => setPage(position-1)}><Icon name="left"/></button>
          {position} / {pages}
          <button className="ato-icon" aria-label={copy.nextPage} disabled={position >= pages} onClick={() => setPage(position+1)}><Icon name="right"/></button>
        </div>
      </footer>
    </section>
    {dialog === 'help' && <Modal title={tr('help')} onClose={() => setDialog(null)}>
      <div className="ato-help"><p>{copy.catalogOnly}</p><p>{copy.frequencyHelp}</p><p>{copy.poolPaused}</p></div>
    </Modal>}
    {(dialog === 'pools' || dialog === 'pick') && <Modal title={dialog === 'pick' ? tr('pick') : tr('manage')}
      size={dialog === 'pools' ? 'wide' : 'default'} onClose={() => setDialog(null)}
      footer={canConfigure && <button className="btn btn-primary" onClick={() => choosePoolAction(props.addPool)}>+ {copy.newPool}</button>}>
      <input className="form-input" type="search" value={poolQuery} onChange={e => setPoolQuery(e.target.value)} placeholder={tr('searchPool')} aria-label={tr('searchPool')}/>
      <div className="ato-pool-list">
        {!poolMatches.length && <p>{pools.length ? tr('empty') : copy.noPools}</p>}
        {poolMatches.map(pool => <div key={pool.id}>
          <button className="ato-pick" onClick={() => choosePoolAction(() => {
            if (dialog === 'pick') props.addRule(pool.id);
            else { change({ ...initial, pool: pool.id }); setTab('rules'); }
          })}>
            <span><b>{pool.name}</b><small>{pool.country} · {pool.rules.length} {tr('rules')} · {pool.active ? copy.active : copy.inactive}</small>
              {dialog === 'pools' && <small>{pool.webhook?.name ?? copy.noWebhook}</small>}
            </span><Icon name="right"/>
          </button>
          {dialog === 'pools' && <div className="ato-controls">
            <button className="btn btn-ghost btn-sm" onClick={() => choosePoolAction(() => props.history(pool.id))}>{copy.history}</button>
            {canConfigure && <>
              <button className="btn btn-ghost btn-sm" onClick={() => choosePoolAction(() => props.editPool(pool))}>{copy.edit}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => choosePoolAction(() => props.togglePool(pool))}>{pool.active ? tr('pause') : tr('enable')}</button>
              <button className="btn btn-ghost btn-sm ato-danger" onClick={() => choosePoolAction(() => props.deletePool(pool))}>{copy.remove}</button>
              <button className="btn btn-primary btn-sm" onClick={() => choosePoolAction(() => props.addRule(pool.id))}>+ {copy.addRule}</button>
            </>}
          </div>}
        </div>)}
      </div>
    </Modal>}
    {confirm && <Modal title={confirm.action === 'run' ? copy.run : copy.stop} onClose={() => setConfirm(null)}
      footer={<><button className="btn btn-ghost" onClick={() => setConfirm(null)}>{copy.cancel}</button>
        <button className="btn btn-primary" disabled={changed} onClick={() => {
          if (confirm.action === 'run') props.run(confirm.row.rule);
          else props.stop(confirm.row.rule);
          setConfirm(null);
        }}>{confirm.action === 'run' ? copy.run : copy.stop}</button></>}>
      <div className="ato-help">
        <b>{confirm.row.rule.name} · {confirm.row.rule.brand.brandName}</b>
        <p>{number(confirm.row.rule.shopIds.length)} {tr('shops')} · {number(confirm.row.rule.upcs.length)} UPC · Stock {number(confirm.row.rule.stockValue)}</p>
        {confirm.action === 'stop' && <p>{tr('warning')}</p>}
        {changed && <p role="alert" className="error-banner">{tr('changed')}</p>}
      </div>
    </Modal>}
  </main>;
}
