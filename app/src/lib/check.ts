// Small checks for what comes out of storage: anything not of the right shape is its fallback, never a crash later on.
export type Fields = Readonly<Record<string, unknown>>;

export const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : {});
export const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
export const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
export const count = (value: unknown, fallback = 0): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
export const flag = (value: unknown): boolean => value === true;
export const oneOf = <T extends string | number>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);
export const known = <T>(values: readonly (T | null)[]): T[] => values.filter((value): value is T => value !== null);
