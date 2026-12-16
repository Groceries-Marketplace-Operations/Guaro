import { registerHandler, type HandlerContext } from '../handler.processor';
import { runSpecialHours } from './special-hours';

export async function scheduleUpdateBusinessHours(ctx: HandlerContext) {
  const filename = ctx.field('Excel File');
  if (!filename) throw new Error('A confirmed business hours workbook is required.');
  return runSpecialHours(ctx, filename);
}

registerHandler('schedule_update_business_hours', scheduleUpdateBusinessHours);
