import { ForbiddenException } from '@nestjs/common';
import type { PermissionAccessService } from '../access-control/permission-access.service';
import type { JwtUser } from '../auth/types/jwt-user.interface';
import type { SectionAccessService } from '../sections/section-access.service';
import { BUSINESS_HOURS_HANDLER } from './business-hours';

export const BUSINESS_HOURS_PERMISSION = 'tasks.create_business_hours';

interface TaskTypeScope {
  sectionIds: string[] | null;
  businessHours: boolean;
}

interface TaskTypeDefinition {
  active: boolean;
  sectionId: string;
  stepDefinitions: ReadonlyArray<{ executionType: string; handler: { name: string } | null }>;
}

// An independent hours grant must never turn the account's read-only sections
// into creation privileges, even when the caller omits the picker flag.
export async function taskTypeScope(
  user: JwtUser,
  permissions: PermissionAccessService,
  sections: SectionAccessService,
  forCreation: boolean,
): Promise<TaskTypeScope> {
  const create = await permissions.can(user, ['tasks.create']);
  const browse = !forCreation && !create && await permissions.can(user, ['tasks.view', 'bpo.team']);
  if (create && await permissions.can(user, ['tasks.create_all_sections'])) {
    return { sectionIds: null, businessHours: false };
  }
  return {
    sectionIds: create || browse ? await sections.accessibleSectionIds(user) : [],
    businessHours: await permissions.can(user, [BUSINESS_HOURS_PERMISSION]),
  };
}

export function isBusinessHoursPilot(type: TaskTypeDefinition) {
  const [step] = type.stepDefinitions;
  return type.active && type.stepDefinitions.length === 1 && step.executionType === 'automatic'
    && step.handler?.name === BUSINESS_HOURS_HANDLER;
}

export function assertTaskInScope(scope: TaskTypeScope, type: TaskTypeDefinition) {
  if (scope.sectionIds === null || scope.sectionIds.includes(type.sectionId)) return 'section';
  if (scope.businessHours && isBusinessHoursPilot(type)) return 'business-hours';
  throw new ForbiddenException('You do not have access to this task type');
}
