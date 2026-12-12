export const DEFAULT_FORWARD_TIMEOUT_SECONDS = 5;
export const MAX_FORWARD_TIMEOUT_SECONDS = 300;

export function normalizeForwardingSettings(
  input: { timeoutSeconds?: unknown; retryOnNoResponse?: unknown },
  current: { timeoutSeconds?: number; retryOnNoResponse?: boolean } = {},
) {
  const timeoutSeconds = input.timeoutSeconds === undefined
    ? current.timeoutSeconds ?? DEFAULT_FORWARD_TIMEOUT_SECONDS : input.timeoutSeconds;
  const retryOnNoResponse = input.retryOnNoResponse === undefined
    ? current.retryOnNoResponse ?? true : input.retryOnNoResponse;
  if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds)
    || timeoutSeconds < 1 || timeoutSeconds > MAX_FORWARD_TIMEOUT_SECONDS) {
    throw new Error('Timeout must be an integer between 1 and 300 seconds');
  }
  if (typeof retryOnNoResponse !== 'boolean') throw new Error('retryOnNoResponse must be a boolean');
  return { timeoutSeconds, retryOnNoResponse };
}
