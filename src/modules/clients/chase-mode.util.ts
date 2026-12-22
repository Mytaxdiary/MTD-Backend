export type ChaseMode = 'auto' | 'manual';

/** Existing, new, and unknown values stay manual until the firm sets auto. */
export function normalizeChaseMode(value: unknown): ChaseMode {
  return value === 'auto' ? 'auto' : 'manual';
}

export function withChaseMode<T extends { chaseMode?: unknown }>(
  client: T,
): T & { chaseMode: ChaseMode } {
  client.chaseMode = normalizeChaseMode(client.chaseMode);
  return client as T & { chaseMode: ChaseMode };
}
