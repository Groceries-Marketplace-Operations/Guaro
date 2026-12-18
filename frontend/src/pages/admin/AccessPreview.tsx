import { missingViews, taskPreview, type TaskDirectory } from './accessInsights';
import './access-preview.css';

export function CreationPreview({ directory, permissions, sectionIds }: {
  directory: TaskDirectory; permissions: string[]; sectionIds: string[];
}) {
  const { enabled, pilot, reason } = taskPreview(directory, permissions, sectionIds);
  return <aside className="access-scope" aria-label="Vista previa de creación">
    <div className="access-scope-title" aria-live="polite">
      <strong>Horarios · Business Hours Update</strong>
      <span className={pilot ? 'badge badge-green' : 'badge badge-gray'}>{pilot ? 'Habilitado' : 'Sin acceso'}</span>
    </div>
    <p>{reason}</p>
    <details>
      <summary>{enabled.length} de {directory.creationTypes.length} tipos disponibles en Nueva tarea</summary>
      {directory.sections.map(section => {
        const matches = enabled.filter(type => type.sectionId === section.id);
        return matches.length > 0 && <div key={section.id}><strong>{section.name}</strong>
          <ul>{matches.map((item, i) => <li key={i}>{item.name}</li>)}</ul></div>;
      })}
      {!enabled.length && <p>Ver tareas por sí solo permite consultar, sin crear solicitudes.</p>}
    </details>
  </aside>;
}

export function AccessHints({ permissions, catalog, onAdd }: {
  permissions: string[]; catalog: {key: string; label: string}[]; onAdd?: (key: string) => void;
}) {
  const missing = missingViews(permissions, catalog);
  if (!missing.length) return null;
  return <div className="access-hints" role="status">
    <strong>Revisa el acceso a la pantalla</strong>
    <p>Estas acciones también se usan en otras pantallas. Si la persona necesita abrirlas, agrega los permisos de consulta correspondientes.</p>
    {missing.map(item => onAdd
      ? <button key={item.key} type="button" className="btn btn-ghost btn-sm" onClick={() => onAdd(item.key)}>+ {item.label}</button>
      : <span className="badge badge-gray" key={item.key}>{item.label}</span>)}
  </div>;
}
