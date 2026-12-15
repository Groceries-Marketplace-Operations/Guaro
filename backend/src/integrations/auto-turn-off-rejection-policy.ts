import { IsInt, Max, Min } from 'class-validator';

export const DEFAULT_REJECTION_MINUTES = 3;
export const MAX_REJECTION_MINUTES = 1440;
export const REJECTION_MINUTES_KEY = 'auto-turn-off:settings:rejection-minutes';

export class RejectionPolicyDto {
  @IsInt()
  @Min(1)
  @Max(MAX_REJECTION_MINUTES)
  minutes: number;
}

export async function rejectionMinutes(store: { get(key: string): Promise<string | null> }) {
  const value = Number(await store.get(REJECTION_MINUTES_KEY));
  return Number.isInteger(value) && value >= 1 && value <= MAX_REJECTION_MINUTES
    ? value : DEFAULT_REJECTION_MINUTES;
}
