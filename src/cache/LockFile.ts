/* eslint-disable no-console */
import { join } from "node:path";
import { existsSync, mkdirSync, unlinkSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import sleep from "../sleep.js";
import TimeoutError from "../core/TimeoutError.js";

const lockFolder = join("/tmp", "locks");

if (!existsSync(lockFolder)) {
    mkdirSync(lockFolder, { recursive: true });
}

const seconds = 1000;
const minutes = 60 * seconds;
const hours = 60 * minutes;

export default class LockFile implements Disposable {

    static lock(
        someKey: string,
        timeout = 2 * hours,
        interval = 3000,
        throwOnFail = true,

    ) {
        return this.lockSlot(someKey, 1, { timeout, interval, throwOnFail })
    }

    static async lockSlot(
        someKey: string,
        maxLocks = 1,
        {
            timeout = 2 * hours,
            interval = 3000,
            throwOnFail = true,
        } = {}
    ) {
        const sha256 = createHash("sha256");
        const hash = sha256.update(someKey).digest("hex");

        let now = Date.now();
        const till = now + timeout;

        let lastError = null as Error;

        do {
            for (let i = 0; i < maxLocks; i++) {
                const lockFile = join(lockFolder, `${hash}-${i}.lock`);

                try {
                    // Check if this slot is free
                    if (!existsSync(lockFile)) {
                        return new LockFile(lockFile);
                    }

                    const stat = statSync(lockFile);
                    const past = now - 15000;
                    if (stat.mtimeMs < past) {
                        // Slot is dead: delete and immediately claim it
                        unlinkSync(lockFile);
                        return new LockFile(lockFile);
                    }
                } catch (error) {
                    // If another process grabbed this slot simultaneously (EEXIST) or deleted it (ENOENT),
                    // record the error and let the for-loop try the next index (i + 1)
                    lastError = error;
                }
            }

            await sleep(interval);
            now = Date.now();
        } while (now < till);

        if (throwOnFail) {
            lastError ??= new TimeoutError("lock timed out");
            throw new Error(`Could not acquire lock for ${someKey} (maxLocks: ${maxLocks}), Reason: ${lastError?.stack ?? lastError?.toString()}`);
        }

        return {
            locked: false,
            timer: void 0,

            [Symbol.dispose]() {
                // do nothing..
            }
        };
    }

    timer: any;
    public locked: any;

    constructor(private readonly lockFile: string) {
        writeFileSync(lockFile, "locked", { flag: "wx", flush: true });

        this.locked = true;

        this.timer = setInterval(() => {
            try {
                const now = new Date();
                utimesSync(lockFile, now, now);
            } catch {
                // do nothing
            }
        }, 1000);

        this.timer.unref();
    }

    [Symbol.dispose]() {
        try {
            clearInterval(this.timer);
            if (existsSync(this.lockFile)) {
                unlinkSync(this.lockFile);
            }
        } catch (error) {
            // ignore error...
            console.error(error);
        }
    }
}
