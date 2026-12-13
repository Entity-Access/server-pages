/* eslint-disable no-console */
import { existsSync, mkdirSync, rmSync, rmdirSync } from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import { join, parse } from "path";
import { LocalFile } from "./LocalFile.js";
import { Stream } from "node:stream";

const doNothing = () => void 0;

const tmpdir = os.tmpdir();

const tmpFolder =  join(tmpdir, "tmp-folders");

if (!existsSync(tmpFolder)) {
    try {
        mkdirSync(tmpFolder, { recursive: true });
    } catch {
        // ignore
    }
}

let id = 1;

export default class TempFolder implements Disposable {

    public readonly folder: string;

    constructor(suffix = "", root = tmpFolder) {
        for(;;) {
            let folder = join(root, suffix ? `tf-${suffix}-${id++}` : `tf-${id++}`);
            if (existsSync(folder)) {
                continue;
            }
            try {
                mkdirSync(folder);
                this.folder = folder;
                return;
            } catch {
                continue;
            }
        }
    }

    createTempFile(suffix = "file.dat") {
        for(;;) {
            const name = `${Date.now().toString(36)}-${suffix}`;
            if(existsSync(name)) {
                continue;
            }
            return new LocalFile(join(this.folder, name), name, void 0, () => void 0);
        }
    }

    async *read() {
        for(const f of await fsp.readdir(this.folder, { recursive: true, withFileTypes: true })) {
            if (f.isDirectory()) {
                continue;
            }
            const lf = new LocalFile(join(f.parentPath, f.name), void 0, void 0, doNothing);
            yield lf;
        }
    }

    get(name: string, mimeType?: string, keep = false, useSafeFileName = true) {
        let fileName = name;
        if (useSafeFileName) {
            fileName = name.replaceAll(/[^\.\-_\p{L}\p{N}]/ug, "_");
        }
        return new LocalFile(join(this.folder, fileName), name, mimeType, keep ? doNothing : void 0);
    }

    async copy(fileName: string, src: LocalFile, contentType?: string) {
        fileName ||= "temp.dat";
        const qIndex = fileName.indexOf("?");
        if (qIndex !== -1) {
            fileName = fileName.substring(0, qIndex);
        }
        const tf = await this.get(fileName, contentType);
        await src.copyTo(tf);
        return tf;
    }

    async createFrom(fileName: string, content: Buffer | Stream, contentType: string) {
        fileName ||= "temp.dat";
        const qIndex = fileName.indexOf("?");
        if (qIndex !== -1) {
            fileName = fileName.substring(0, qIndex);
        }
        const tf = await this.get(fileName, contentType);
        await fsp.writeFile(tf.path, content);
        return tf;
    }

    [Symbol.dispose]() {
        try {
            fsp.rm(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 10000}).catch(console.warn);
        } catch (error) {
            console.warn(error);
        }
    }

}
