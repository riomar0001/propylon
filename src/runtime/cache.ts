/** A shared cache such as Redis. Values are JSON text. Honor `ttlMs`, or old entries stay forever. */
export interface ExternalCache {
  get(key: string): Promise<string | null | undefined>;
  set(key: string, value: string, ttlMs: number): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

interface Entry<T> {
  readonly scope: string;
  readonly value: T;
  readonly expiresAt: number;
}

/** Least recently used entries leave first when the cache is full (RES-3). Times are monotonic milliseconds. */
export class LocalCache<T> {
  readonly #entries = new Map<string, Entry<T>>();
  readonly #maxEntries: number;
  #generation = 0;

  constructor(maxEntries: number) {
    this.#maxEntries = maxEntries;
  }

  /** Changes at each eviction. A value that was loaded under an older generation must not be stored. */
  get generation(): number {
    return this.#generation;
  }

  get(key: string, monotonicMs: number): T | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined) return undefined;
    this.#entries.delete(key);
    if (monotonicMs >= entry.expiresAt) return undefined;
    this.#entries.set(key, entry);
    return entry.value;
  }

  set(key: string, scope: string, value: T, expiresAt: number, generation: number): void {
    if (generation !== this.#generation) return;
    this.#entries.delete(key);
    this.#entries.set(key, { scope, value, expiresAt });
    if (this.#entries.size <= this.#maxEntries) return;
    const oldest = this.#entries.keys().next();
    if (!oldest.done) this.#entries.delete(oldest.value);
  }

  evictScope(scope: string): void {
    this.#generation += 1;
    for (const [key, entry] of [...this.#entries]) if (entry.scope === scope) this.#entries.delete(key);
  }

  clear(): void {
    this.#generation += 1;
    this.#entries.clear();
  }
}
