import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '../../components/ui/Modal';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { AccessHints, CreationPreview } from './AccessPreview';
import { accessError, refreshAccessPanels, type TaskDirectory } from './accessInsights';
import { accessControlApi } from '../../api';
import type { AccountRole } from '../../types';

interface AreaAccount {
  id: string;
  name: string;
  email: string;
  roles: AccountRole[];
  section?: { id: string; name: string } | null;
  immutable: boolean;
}

interface AreaPermission { key: string; label: string; allowedRoles: AccountRole[]; description: string }
interface AreaMember {
  account: Omit<AreaAccount, 'immutable'>;
  immutable: boolean;
  permissions: string[];
}
interface AccessArea {
  key: string;
  visibilityPermissions: string[];
  name: string;
  permissions: AreaPermission[];
  members: AreaMember[];
}
interface AreaAccessResponse {
  accounts: AreaAccount[];
  areas: AccessArea[];
}
interface EditorState {
  areaKey: AccessArea['key'];
  accountId: string;
  permissions: string[];
}

const ROLE_LABELS: Record<AccountRole, string> = {
  user: 'Usuario', bpo: 'BPO', admin: 'Admin', director: 'Director', super_admin: 'Super Admin',
};

export default function AreaAccessPanel({ directory }: { directory: TaskDirectory }) {
  const qc = useQueryClient();
  const [areaKey, setAreaKey] = useState('tasks');
  const [permissionSearch, setPermissionSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [saved, setSaved] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const taskAccount = editor?.areaKey === 'tasks' ? editor.accountId : '';
  const scope = useQuery<{ effectiveSectionIds: string[] }>({
    queryKey: ['access-account-profile', taskAccount],
    queryFn: () => accessControlApi.accountProfile(taskAccount).then(response => response.data),
    enabled: Boolean(taskAccount),
  });
  const access = useQuery<AreaAccessResponse>({
    queryKey: ['access-area-summary'],
    queryFn: () => accessControlApi.areaAccess().then(response => response.data),
  });
  const update = useMutation({
    mutationFn: (value: EditorState) => accessControlApi.updateAreaAccess(value.areaKey, value.accountId, value.permissions),
    onSuccess: async (_, value) => {
      const person = access.data?.accounts.find(a => a.id === value.accountId);
      setSaved('Acceso actualizado para ' + (person?.name ?? 'la persona seleccionada') + '.');
      setEditor(null);
      await refreshAccessPanels(qc);
    },
  });

  const openEditor = (area: AccessArea, member?: AreaMember) => {
    setPermissionSearch('');
    setSaved('');
    setEditor({
      areaKey: area.key,
      accountId: member?.account.id ?? '',
      permissions: member?.permissions ?? [],
    });
    update.reset();
  };

  const selectAccount = (area: AccessArea, accountId: string) => {
    setPermissionSearch('');
    update.reset();
    const existing = area.members.find(member => member.account.id === accountId);
    setEditor({
      areaKey: area.key,
      accountId,
      permissions: existing?.permissions ?? [],
    });
  };

  const remove = (area: AccessArea, member: AreaMember) => {
    if (!window.confirm(`¿Retirar todo el acceso a ${area.name} de ${member.account.name}?`)) return;
    update.mutate({ areaKey: area.key, accountId: member.account.id, permissions: [] });
  };

  if (access.isLoading) return <p className="text-muted">Cargando accesos por área…</p>;
  if (access.isError || !access.data) return <div className="error-banner">No se pudieron cargar los accesos por área.</div>;

  const editingArea = editor ? access.data.areas.find(area => area.key === editor.areaKey) : undefined;
  const selectedArea = access.data.areas.find(area => area.key === areaKey) ?? access.data.areas[0];
  const selectedAccount = access.data.accounts.find(account => account.id === editor?.accountId);
  const choices = editingArea?.permissions.filter(permission => selectedAccount?.roles.some(role => permission.allowedRoles.includes(role))) ?? [];
  const validSelection = !editor?.permissions.length || editingArea?.visibilityPermissions.some(key => editor.permissions.includes(key));
  const matchingMembers = selectedArea?.members.filter(({account}) => (account.name + ' ' + account.email).toLowerCase().includes(memberSearch.trim().toLowerCase())) ?? [];
  const permanentMembers = new Set(editingArea?.members.filter(member => member.immutable).map(member => member.account.id));
  const editableAccounts = access.data.accounts.filter(account => !account.immutable && !permanentMembers.has(account.id)
    && selectedArea.permissions.some(permission => account.roles.some(role => permission.allowedRoles.includes(role))));
  const visibleChoices = choices.filter(item => (item.label + ' ' + item.description + ' ' + item.key)
    .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(permissionSearch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim()));
  const toggle = (permission: string) => setEditor(value => value && ({ ...value, permissions: value.permissions.includes(permission)
    ? value.permissions.filter(key => key !== permission) : [...value.permissions, permission] }));

  return <div style={{ display: 'grid', gap: 18 }}>
    <div className="access-filters">
      <label>Área<select className="form-select" value={selectedArea?.key ?? ''} onChange={event => {setAreaKey(event.target.value); setSaved(''); setMemberSearch(''); update.reset();}}>{access.data.areas.map(area => <option key={area.key} value={area.key}>{area.name}</option>)}</select></label>
      <label>Buscar entre quienes ya tienen acceso<input className="form-input" type="search" placeholder="Nombre o correo" value={memberSearch} onChange={event => setMemberSearch(event.target.value)} /></label>
      {editableAccounts.length > 0 && <button className="btn btn-primary" disabled={update.isPending} onClick={() => openEditor(selectedArea)}>Asignar permisos</button>}
    </div>
    {areaKey === 'tasks' && <div className="alert alert-info">Para habilitar el Excel de horarios, elige <strong>Asignar permisos</strong>, busca a la persona y marca <strong>Horarios · acceso directo al piloto</strong>. Verás qué tareas podrá crear antes de guardar.</div>}
    {areaKey === 'taskTypes' && <div className="alert alert-info">Administrar tipos de tarea es un acceso permanente de los administradores. Para dar permiso de crear solicitudes, elige el área Tareas.</div>}
    {saved && !update.isError && <div role="status" className="alert alert-info">{saved}</div>}
    {update.isError && !editor && <div className="error-banner">{accessError(update.error,'No se pudo actualizar el acceso.')}</div>}
    {access.data.areas.filter(area => area.key === selectedArea?.key).map(area => <section className="card" key={area.key} style={{ padding: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <div><h2 style={{ margin: 0 }}>{area.name}</h2><p className="text-muted text-sm" style={{ marginTop: 4 }}>{area.members.length} personas con permisos</p></div>
        <small className="text-muted">Los cambios solo afectan a la persona elegida.</small>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Persona</th><th>Rol y sección</th><th>Accesos efectivos</th><th></th></tr></thead><tbody>
        {matchingMembers.map(member => <tr key={member.account.id}>
          <td><strong>{member.account.name}</strong><div className="text-muted text-sm">{member.account.email}</div></td>
          <td>{member.account.roles.map(role => ROLE_LABELS[role]).join(', ')}<div className="text-muted text-sm">{member.account.section?.name ?? 'Sin sección'}</div></td>
          <td><div className="access-members">{member.permissions.slice(0, 4).map(permission => {
            const label = area.permissions.find(item => item.key === permission)?.label ?? permission;
            return <span key={permission} className="badge badge-gray">{label}</span>;
          })}{member.permissions.length > 4 && <details><summary>+ {member.permissions.length - 4} más</summary>
            <div className="access-members">{member.permissions.slice(4).map(key => <span key={key} className="badge badge-gray">{area.permissions.find(item => item.key === key)?.label ?? key}</span>)}</div>
          </details>}</div></td>
          <td style={{ whiteSpace: 'nowrap' }}>
            {member.immutable
              ? <span className="text-muted text-sm">Permanente</span>
              : <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => openEditor(area, member)}>Editar</button>
                  <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} disabled={update.isPending} onClick={() => remove(area, member)}>Eliminar</button>
                </div>}
          </td>
        </tr>)}
        {!matchingMembers.length && <tr><td colSpan={4}><div className="empty-state"><p>{memberSearch ? 'No hay coincidencias.' : 'No hay personas con acceso.'}</p></div></td></tr>}
      </tbody></table></div>
    </section>)}

    {editor && editingArea && <Modal
      title={`Acceso a ${editingArea.name}`}
      className="access-editor" size="wide"
      onClose={() => {if (!update.isPending) setEditor(null);}}
      footer={<>
        <button className="btn btn-ghost" disabled={update.isPending} onClick={() => setEditor(null)}>Cancelar</button>
        <button className="btn btn-primary" disabled={!editor.accountId || !validSelection || update.isPending || (!editor.permissions.length && !editingArea.members.some(m => m.account.id === editor.accountId))} onClick={() => update.mutate(editor)}>{update.isPending ? 'Guardando…' : 'Guardar acceso'}</button>
      </>}
    >
      <div className="modal-body">
        <div>
          <span className="form-label">Persona</span>
          <SearchableSelect value={editor.accountId} ariaLabel="Persona" placeholder="Buscar por nombre o correo"
            clearLabel="Cambiar persona" moreResultsLabel="{count} opciones más. Escribe para filtrar."
            disabled={update.isPending}
            options={editableAccounts.map(a => ({ value: a.id, label: a.name, description: a.email }))}
            onChange={id => selectAccount(editingArea, id)} />
          {selectedAccount && <p className="form-hint">{selectedAccount.email} · {selectedAccount.roles.map(role => ROLE_LABELS[role]).join(', ')} · {selectedAccount.section?.name ?? 'Sin sección'}</p>}
        </div>
        {selectedAccount && <>
          {taskAccount && (scope.data
            ? <CreationPreview directory={directory} permissions={editor.permissions} sectionIds={scope.data.effectiveSectionIds} />
            : <div className={scope.isError ? 'error-banner' : 'text-muted'}>{scope.isError ? 'No se pudo obtener el alcance de esta persona.' : 'Consultando secciones permitidas…'}</div>)}
          <div className="access-toolbar">
            <div className="access-row">
              <strong>Permisos seleccionados · {editor.permissions.length}</strong>
              {choices.length > 7 && <input type="search" aria-label="Filtrar permisos" className="form-input" style={{width: 250}} value={permissionSearch} onChange={event => setPermissionSearch(event.target.value)} placeholder="Buscar una función…" />}
            </div>
            <AccessHints permissions={editor.permissions} catalog={choices} onAdd={toggle} />
            <div className="access-choices">
              {visibleChoices.map(p => <label key={p.key} className="access-choice">
                <input type="checkbox" disabled={update.isPending} checked={editor.permissions.includes(p.key)} onChange={() => toggle(p.key)} />
                <span><strong>{p.label}</strong><small>{p.description}</small></span>
              </label>)}
            </div>
            {!visibleChoices.length && <p className="text-muted">No se encontraron permisos para esta búsqueda y rol.</p>}
            {visibleChoices.length > 1 && <label className="text-sm">
              <input type="checkbox" disabled={update.isPending} checked={visibleChoices.every(p => editor.permissions.includes(p.key))}
                onChange={event => {
                  const shown = new Set(visibleChoices.map(p => p.key));
                  const permissions = event.target.checked
                    ? [...new Set([...editor.permissions, ...shown])]
                    : editor.permissions.filter(key => !shown.has(key));
                  setEditor({ ...editor, permissions });
                }} /> Seleccionar todos los permisos visibles ({visibleChoices.length})
            </label>}
          </div>
          {!validSelection && <p className="form-hint">Selecciona también un permiso que permita abrir un módulo de esta área.</p>}
          {editor.permissions.length === 0 && editingArea.members.some(m => m.account.id === editor.accountId) &&
            <div className="access-hints">Al guardar retirarás todos los permisos de esta área para la persona seleccionada.</div>}
        </>}
        {update.isError && <div className="error-banner">{accessError(update.error, 'No se pudo actualizar el acceso.')}</div>}
      </div>
    </Modal>}
  </div>;
}
