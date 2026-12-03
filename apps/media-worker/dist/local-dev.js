import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { handleMediaRequest } from './handler.js';
const META_SUFFIX = '.__r2meta.json';
class LocalDiskR2Bucket {
    rootDir;
    constructor(rootDir) {
        this.rootDir = rootDir;
    }
    dataPath(key) {
        const safeRel = key.replace(/^\/+/, '');
        return resolve(this.rootDir, safeRel);
    }
    metaPath(key) {
        return `${this.dataPath(key)}${META_SUFFIX}`;
    }
    async readMeta(key) {
        try {
            const raw = await readFile(this.metaPath(key), 'utf8');
            return JSON.parse(raw);
        }
        catch {
            return {};
        }
    }
    async head(key) {
        try {
            const st = await stat(this.dataPath(key));
            const meta = await this.readMeta(key);
            return {
                key,
                size: st.size,
                etag: `"${key}"`,
                ...(meta.httpMetadata ? { httpMetadata: meta.httpMetadata } : {}),
                ...(meta.customMetadata ? { customMetadata: meta.customMetadata } : {}),
            };
        }
        catch {
            return null;
        }
    }
    async get(key) {
        try {
            const bytes = new Uint8Array(await readFile(this.dataPath(key)));
            const meta = await this.readMeta(key);
            return {
                key,
                size: bytes.length,
                etag: `"${key}"`,
                ...(meta.httpMetadata ? { httpMetadata: meta.httpMetadata } : {}),
                ...(meta.customMetadata ? { customMetadata: meta.customMetadata } : {}),
                body: null,
                async arrayBuffer() {
                    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                },
                async text() {
                    return new TextDecoder().decode(bytes);
                },
            };
        }
        catch {
            return null;
        }
    }
    async put(key, value, options) {
        const filePath = this.dataPath(key);
        await mkdir(dirname(filePath), { recursive: true });
        const bytes = typeof value === 'string'
            ? new TextEncoder().encode(value)
            : value instanceof Uint8Array
                ? value
                : new Uint8Array(value);
        await writeFile(filePath, bytes);
        const meta = {
            ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
            ...(options?.customMetadata ? { customMetadata: options.customMetadata } : {}),
        };
        await writeFile(this.metaPath(key), JSON.stringify(meta), 'utf8');
        return {
            key,
            size: bytes.length,
            etag: `"${key}"`,
            ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
            ...(options?.customMetadata ? { customMetadata: options.customMetadata } : {}),
        };
    }
    async delete(keys) {
        const list = typeof keys === 'string' ? [keys] : keys;
        for (const k of list) {
            await rm(this.dataPath(k), { force: true });
            await rm(this.metaPath(k), { force: true });
        }
    }
    async list(options) {
        const prefix = options?.prefix ?? '';
        const objects = [];
        const walk = async (dir, relBase) => {
            let entries;
            try {
                entries = await readdir(dir, { withFileTypes: true });
            }
            catch {
                return;
            }
            for (const entry of entries) {
                const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
                const full = join(dir, entry.name);
                if (entry.isDirectory()) {
                    await walk(full, rel);
                }
                else if (!entry.name.endsWith(META_SUFFIX) && rel.startsWith(prefix)) {
                    const obj = await this.head(rel);
                    if (obj) {
                        objects.push(obj);
                    }
                }
            }
        };
        await walk(this.rootDir, '');
        return { objects, truncated: false };
    }
}
async function readIncomingBody(req) {
    const chunks = [];
    for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    return new Uint8Array(Buffer.concat(chunks));
}
async function toWebRequest(req, origin) {
    const method = req.method ?? 'GET';
    const url = `${origin}${req.url ?? '/'}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') {
            headers.set(k, v);
        }
        else if (Array.isArray(v)) {
            headers.set(k, v.join(', '));
        }
    }
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
        return new Request(url, { method, headers });
    }
    const body = await readIncomingBody(req);
    return new Request(url, {
        method,
        headers,
        body: new Uint8Array(body).buffer,
    });
}
async function writeWebResponse(res, webRes) {
    res.statusCode = webRes.status;
    webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
    });
    if (!webRes.body) {
        res.end();
        return;
    }
    const bytes = new Uint8Array(await webRes.arrayBuffer());
    res.end(bytes);
}
const port = Number(process.env['PORT'] ?? 8787);
const host = process.env['HOST'] ?? '127.0.0.1';
const dataDir = resolve(process.cwd(), process.env['LOCAL_R2_DIR'] ?? '.local-r2');
const bucket = new LocalDiskR2Bucket(dataDir);
const origin = `http://${host}:${port}`;
const server = createServer((req, res) => {
    void (async () => {
        try {
            const webReq = await toWebRequest(req, origin);
            const webRes = await handleMediaRequest(webReq, {
                MEDIA_BUCKET: bucket,
                DEFAULT_ORPHAN_DAYS: process.env['DEFAULT_ORPHAN_DAYS'] ?? '15',
                SERVER_MAX_ORPHAN_DAYS: process.env['SERVER_MAX_ORPHAN_DAYS'] ?? '30',
                ALLOWED_ORIGINS: process.env['ALLOWED_ORIGINS'] ?? '*',
                ...(process.env['ADMIN_TOKEN'] ? { ADMIN_TOKEN: process.env['ADMIN_TOKEN'] } : {}),
            });
            await writeWebResponse(res, webRes);
        }
        catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        }
    })();
});
server.listen(port, host, () => {
    console.log(`[media-worker] Local R2/Blossom server ouvindo em ${origin} (dados em ${dataDir})`);
});
//# sourceMappingURL=local-dev.js.map