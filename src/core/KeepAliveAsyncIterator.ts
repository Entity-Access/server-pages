import sleep from "../sleep.js";

export class Ping {
  toString(): string {
    return '';
  }

  toJSON(): string {
    return 'null';
  }
}

export class KeepAliveAsyncIterator<
  T,
  TReturn = any,
  TNext = unknown
> implements AsyncIterableIterator<T | Ping, TReturn, TNext> {

  private readonly timer: any;
  private readonly signal?: AbortSignal;

  private pendingResolve;
  private pendingReject;
  
  private closed = false;

  private readonly onAborted = () => {
    const reject = this.pendingReject;
    this.dispose(); // 3. Clean up timer & listener on abort
    reject?.(new Error("Aborted"));
  };
  
  constructor(
    source: AsyncGenerator<T, TReturn, TNext>,
    {
        intervalMs = 15_000,
        signal = void 0 as AbortSignal
    } = {}
  ) {

    if(signal?.aborted) {
        throw new Error("Aborted");
    }

    this.signal = signal;
    signal?.addEventListener("abort", this.onAborted);

    const ping = new Ping();

    this.timer = setInterval(() => {
        this.pendingResolve?.({ value: ping, done: false });
        this.pendingResolve = null;
    }, intervalMs);

    (async () => {
        for await(const item of source) {
            while(!this.closed && !this.pendingResolve) {
                await sleep(1000);
            }
            if (this.closed || !this.pendingResolve) return;
            const { pendingResolve } = this;
            this.pendingResolve = null;
            pendingResolve({ value: item, done: false });
        }

        while(!this.closed && !this.pendingResolve) {
            await sleep(1000);
        }
        if (this.closed || !this.pendingResolve) return;
        const { pendingResolve } = this;
        this.pendingResolve = null;
        this.dispose();
        pendingResolve({ value: void 0, done: true });

    })().catch((err) => {
      const reject = this.pendingReject;
      this.dispose();
      reject?.(err);
    });
  }

  dispose() {
    this.closed = true;
    clearInterval(this.timer);
    this.signal?.removeEventListener("abort", this.onAborted);
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<T | Ping, TReturn, TNext> {
    return this;
  }

  next(...args: [] | [TNext]) {

     if (this.signal?.aborted) {
      return Promise.reject(new Error("Aborted"));
    }
    if (this.closed) {
      return Promise.resolve({ value: void 0, done: true });
    }

    return new Promise<IteratorResult<T|Ping>>((resolve, reject) => {
        this.pendingResolve = resolve;
        this.pendingReject = reject;
    });
  }

  async return(
    value?: TReturn | PromiseLike<TReturn>
  ): Promise<IteratorResult<T | Ping, TReturn>> {
    this.dispose();
    return { value: await value, done: true };
  }

  async throw(err?: unknown): Promise<IteratorResult<T | Ping, TReturn>> {
    this.dispose();
    throw err;
  }
}
