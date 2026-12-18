import type { QueryClient } from '@tanstack/react-query';

export interface CreationType {
  name: string;
  sectionId: string;
  businessHours: boolean;
}

export type TaskDirectory = {
  creationTypes: CreationType[];
  sections: { id: string; name: string }[];
};

export function taskPreview(directory: TaskDirectory, permissions: string[], sectionIds: string[]) {
  const selected = new Set(permissions);
  const create = selected.has('tasks.create');
  const all = create && selected.has('tasks.create_all_sections');
  const direct = selected.has('tasks.create_business_hours');
  const inScope = (type: CreationType) => create && (all || sectionIds.includes(type.sectionId));
  const enabled = directory.creationTypes.filter(type => inScope(type) || (direct && type.businessHours));
  const pilots = directory.creationTypes.filter(type => type.businessHours);
  const defaultHours = pilots.some(inScope);
  const pilot = pilots.length && (direct || defaultHours);
  const reason = !pilots.length ? 'El piloto está inactivo o aún no se ha configurado.'
    : defaultHours ? (all ? 'Incluido en la creación de todas las secciones.'
      : 'Incluido por Crear tareas y las secciones permitidas. Quitar el acceso directo mantiene esta vía.')
    : direct ? 'El acceso directo permite cargar, validar, programar y confirmar el Excel de cualquier marca.'
    : 'Selecciona Horarios · acceso directo al piloto para habilitarlo sin ampliar las secciones.';
  return { enabled, pilot: Boolean(pilot), reason };
}

const actionParents: Record<string,string> = {
  'tasks.create_all_sections': 'tasks.create',
  'tasks.assign': 'tasks.view',
  'brands.create': 'brands.view', 'brands.update': 'brands.view', 'brands.delete': 'brands.view',
  'sftp_applications.test': 'sftp_applications.manage', 'sftp_applications.update': 'sftp_applications.manage',
  'applications.create': 'applications.manage', 'applications.delete': 'applications.manage',
  'config.webhooks.update': 'config.webhooks', 'config.invitations.update': 'config.invitations',
  'config.users.update': 'config.users', 'config.users.delete': 'config.users',
};

export function missingViews(permissions: string[], catalog: {key: string; label: string}[]) {
  const selected = new Set(permissions);
  const missing = new Set<string>();
  for (const key of permissions) {
    const [group, module, action] = key.split('.');
    const view = actionParents[key] ??
      (group === 'integrations' && ['configure', 'execute'].includes(action) ? group + '.' + module : '');
    if (view && !selected.has(view)) missing.add(view);
  }
  return catalog.filter(item => missing.has(item.key));
}

export function accessError(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  return Array.isArray(data?.message) ? data.message.join(' · ') : data?.message || fallback;
}

export async function refreshAccessPanels(client: QueryClient) {
  await client.invalidateQueries({predicate: q => String(q.queryKey[0]).startsWith('access-')});
}
