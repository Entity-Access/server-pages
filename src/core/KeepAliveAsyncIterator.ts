export class Ping {
  toString(): string {
    return '';
  }

  toJSON(): string {
    return 'null';
  }
}

const TIMEOUT = Symbol('timeout');
const ABORTED = Symbol('aborted');

export class KeepAliveAsyncIterator<
  T,
  TReturn = any,
  TNext = unknown
> implements AsyncIterableIterator<T | Ping, TReturn, TNext> {
  private readonly iterator: AsyncIterator<T, TReturn, TNext>;
  private readonly intervalMs: number;
  private readonly signal?: AbortSignal;
  private nextPromise: Promise<IteratorResult<T, TReturn>> | null = null;
  private done = false;

  constructor(
    source: AsyncIterable<T, TReturn, TNext> | AsyncIterator<T, TReturn, TNext>,
    {
        intervalMs = 15_000,
        signal = void 0 as AbortSignal
    } = {}
  ) {
    this.iterator =
      Symbol.asyncIterator in source
        ? source[Symbol.asyncIterator]()
        : source;
    this.intervalMs = intervalMs;
    this.signal = signal;

    // Handle pre-aborted signals immediately
    if (this.signal?.aborted) {
      this.done = true;
      void this.cleanupSource();
    } else {
      this.signal?.addEventListener('abort', this.onAbort, { once: true });
    }
  }

  get aborted(): boolean {
    return this.signal?.aborted ?? false;
  }

  private onAbort = (): void => {
    if (!this.done) {
      this.done = true;
      this.nextPromise = null;
      void this.cleanupSource();
    }
  };

  private async cleanupSource(): Promise<void> {
    this.signal?.removeEventListener('abort', this.onAbort);
    if (typeof this.iterator.return === 'function') {
      try {
        await this.iterator.return();
      } catch {
        // Ignore cleanup errors on abort
      }
    }
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<T | Ping, TReturn, TNext> {
    return this;
  }

  async next(...args: [] | [TNext]): Promise<IteratorResult<T | Ping, TReturn>> {
    if (this.done || this.aborted) {
      this.done = true;
      return { value: undefined as TReturn, done: true };
    }

    if (!this.nextPromise) {
      this.nextPromise = this.iterator.next(...args);
    }

    let timerId: ReturnType<typeof setTimeout> | undefined;
    let onAbortRace: (() => void) | undefined;

    const timeoutPromise = new Promise<typeof TIMEOUT>((resolve) => {
      timerId = setTimeout(() => resolve(TIMEOUT), this.intervalMs);
    });

    const racers: Promise<
      IteratorResult<T, TReturn> | typeof TIMEOUT | typeof ABORTED
    >[] = [this.nextPromise, timeoutPromise];

    if (this.signal) {
      racers.push(
        new Promise<typeof ABORTED>((resolve) => {
          if (this.signal!.aborted) {
            resolve(ABORTED);
            return;
          }
          onAbortRace = () => resolve(ABORTED);
          this.signal!.addEventListener('abort', onAbortRace, { once: true });
        })
      );
    }

    try {
      const result = await Promise.race(racers);

      if (result === ABORTED) {
        this.done = true;
        this.nextPromise = null;
        return { value: undefined as TReturn, done: true };
      }

      if (result === TIMEOUT) {
        return { value: new Ping(), done: false };
      }

      this.nextPromise = null;

      if (result.done) {
        this.done = true;
        this.signal?.removeEventListener('abort', this.onAbort);
      }

      return result;
    } catch (err) {
      this.nextPromise = null;
      this.done = true;
      this.signal?.removeEventListener('abort', this.onAbort);
      throw err;
    } finally {
      clearTimeout(timerId);
      if (onAbortRace && this.signal) {
        this.signal.removeEventListener('abort', onAbortRace);
      }
    }
  }

  async return(
    value?: TReturn | PromiseLike<TReturn>
  ): Promise<IteratorResult<T | Ping, TReturn>> {
    const alreadyDone = this.done;
    this.done = true;
    this.nextPromise = null;
    this.signal?.removeEventListener('abort', this.onAbort);

    if (!alreadyDone && typeof this.iterator.return === 'function') {
      return await this.iterator.return(value);
    }

    return { value: (await value) as TReturn, done: true };
  }

  async throw(err?: unknown): Promise<IteratorResult<T | Ping, TReturn>> {
    this.done = true;
    this.nextPromise = null;
    this.signal?.removeEventListener('abort', this.onAbort);

    if (typeof this.iterator.throw === 'function') {
      return await this.iterator.throw(err);
    }

    throw err;
  }
}
