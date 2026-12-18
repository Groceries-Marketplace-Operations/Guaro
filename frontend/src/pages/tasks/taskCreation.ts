import { useQuery } from '@tanstack/react-query';
import { taskTypesApi } from '../../api';
import { canStartTask, canStartTaskType } from '../../auth/permissions';
import type { Account, Paginated, TaskType } from '../../types';

type CreationType = TaskType & { businessHours: boolean };

export function creationScope(account: Account | null) {
  return { user: account?.id, section: account?.sectionId, roles: account?.roles, permissions: account?.permissions };
}

export function useCreationCatalog(account: Account | null, enabled = true) {
  return useQuery({
    queryKey: ['task-types', 'for-creation', creationScope(account)],
    enabled: enabled && canStartTask(account),
    queryFn: async () => {
      const types: CreationType[] = [];
      for (let page = 1; ; page++) {
        const response = await taskTypesApi.catalog({ page, limit: 200, forCreation: true });
        const result = response.data as Paginated<CreationType>;
        types.push(...result.data);
        if (!result.data.length || types.length >= result.total || result.data.length < result.limit) break;
      }
      return types.filter(type => canStartTaskType(account, type));
    },
  });
}

export const creationCopy = {
  en: {
    error: 'Could not load the available task types. Try again.',
    unavailable: 'This task type is unavailable. Ask an administrator to check your permissions and section access.',
    created: 'Task created',
    openHours: 'Open the business hours form',
  },
  es: {
    error: 'No se pudieron cargar los tipos de tarea disponibles. Vuelve a intentarlo.',
    unavailable: 'Este tipo de tarea no está disponible. Pide a un administrador que revise tus permisos y el acceso a la sección.',
    created: 'Tarea creada',
    openHours: 'Abrir el formulario de horarios',
  },
  'zh-CN': {
    error: '无法加载可用的任务类型，请重试。',
    unavailable: '该任务类型不可用。请联系管理员检查权限和版块访问权限。',
    created: '任务已创建',
    openHours: '打开营业时间表单',
  },
};

export function creationError(error: unknown, lang: keyof typeof creationCopy) {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return status === 403 || status === 404 ? creationCopy[lang].unavailable : creationCopy[lang].error;
}
