import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, join, resolve, sep } from 'node:path';
import { handleMediaRequest, runOrphanGc } from './handler.js';
import { getMaxAllowedUploadBytes } from './security.js';
import type {
  MediaWorkerEnv,
  R2Bucket,
  R2HTTPMetadata,
  R2ListOptions,
  R2Object,
  R2ObjectBody,
  R2Objects,
  R2PutOptions,
} from './r2-types.js';

const META_SUFFIX = '.__r2meta.json';

interface DiskMeta {
  readonly httpMetadata?: R2HTTPMetadata | undefined;
  readonly customMetadata?: Readonly<Record<string, string>> | undefined;
}

class LocalDiskR2Bucket implements R2Bucket {
  constructor(private readonly rootDir: string) {}

  private dataPath(key: string): string {
    const safeRel = key.replace(/^\/+/, '');
    const root = resolve(this.rootDir);
    const target = resolve(root, safeRel);
    if (target !== root && !target.startsWith(`${root}${sep}`)) {
      throw new Error('Caminho inválido fora do diretório raiz do bucket.');
    }
    return target;
  }

  private metaPath(key: string): string {
    return `${this.dataPath(key)}${META_SUFFIX}`;
  }

  private async readMeta(key: string): Promise<DiskMeta> {
    try {
      const raw = await readFile(this.metaPath(key), 'utf8');
      return JSON.parse(raw) as DiskMeta;
    } catch {
      return {};
    }
  }

  async head(key: string): Promise<R2Object | null> {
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
    } catch {
      return null;
    }
  }

  async get(key: string): Promise<R2ObjectBody | null> {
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
        async arrayBuffer(): Promise<ArrayBuffer> {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
        async text(): Promise<string> {
          return new TextDecoder().decode(bytes);
        },
      };
    } catch {
      return null;
    }
  }

  async put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: R2PutOptions,
  ): Promise<R2Object> {
    const filePath = this.dataPath(key);
    await mkdir(dirname(filePath), { recursive: true });
    const bytes =
      typeof value === 'string'
        ? new TextEncoder().encode(value)
        : value instanceof Uint8Array
          ? value
          : new Uint8Array(value);
    const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await writeFile(tmpPath, bytes);
    await rename(tmpPath, filePath);
    const meta: DiskMeta = {
      ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
      ...(options?.customMetadata ? { customMetadata: options.customMetadata } : {}),
    };
    const metaTarget = this.metaPath(key);
    const metaTmp = `${metaTarget}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await writeFile(metaTmp, JSON.stringify(meta), 'utf8');
    await rename(metaTmp, metaTarget);
    return {
      key,
      size: bytes.length,
      etag: `"${key}"`,
      ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
      ...(options?.customMetadata ? { customMetadata: options.customMetadata } : {}),
    };
  }

  async delete(keys: string | readonly string[]): Promise<void> {
    const list = typeof keys === 'string' ? [keys] : keys;
    for (const k of list) {
      await rm(this.dataPath(k), { force: true });
      await rm(this.metaPath(k), { force: true });
    }
  }

  async list(options?: R2ListOptions): Promise<R2Objects> {
    const prefix = options?.prefix ?? '';
    const objects: R2Object[] = [];
    const walk = async (dir: string, relBase: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full, rel);
        } else if (
          !entry.name.endsWith(META_SUFFIX) &&
          !entry.name.endsWith('.tmp') &&
          rel.startsWith(prefix)
        ) {
          const obj = await this.head(rel);
          if (obj) {
            objects.push(obj);
          }
        }
      }
    };
    // Restringe a varredura ao subdiretório do prefixo (ex.: pending/) em vez de percorrer todo /data
    const slashIdx = prefix.lastIndexOf('/');
    const startRel = slashIdx > 0 ? prefix.slice(0, slashIdx) : '';
    const startDir = startRel ? this.dataPath(startRel) : this.rootDir;
    await walk(startDir, startRel);
    return { objects, truncated: false };
  }
}

class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Payload HTTP excede o teto máximo de ${maxBytes} bytes.`);
    this.name = 'PayloadTooLargeError';
  }
}

async function readIncomingBody(req: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    total += buf.length;
    if (total > maxBytes) {
      req.destroy();
      throw new PayloadTooLargeError(maxBytes);
    }
    chunks.push(buf);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

async function toWebRequest(
  req: IncomingMessage,
  origin: string,
  maxBodyBytes: number,
): Promise<Request> {
  const method = req.method ?? 'GET';
  const url = `${origin}${req.url ?? '/'}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') {
      headers.set(k, v);
    } else if (Array.isArray(v)) {
      headers.set(k, v.join(', '));
    }
  }
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return new Request(url, { method, headers });
  }
  const body = await readIncomingBody(req, maxBodyBytes);
  return new Request(url, {
    method,
    headers,
    body: new Uint8Array(body).buffer,
  });
}

async function writeWebResponse(res: ServerResponse, webRes: Response): Promise<void> {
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
const workerEnv: MediaWorkerEnv = {
  MEDIA_BUCKET: bucket,
  DEFAULT_ORPHAN_DAYS: process.env['DEFAULT_ORPHAN_DAYS'] ?? '30',
  SERVER_MAX_ORPHAN_DAYS: process.env['SERVER_MAX_ORPHAN_DAYS'] ?? '30',
  ALLOWED_ORIGINS: process.env['ALLOWED_ORIGINS'] ?? '*',
  ...(process.env['MAX_UPLOAD_BYTES'] ? { MAX_UPLOAD_BYTES: process.env['MAX_UPLOAD_BYTES'] } : {}),
  ...(process.env['ADMIN_TOKEN'] ? { ADMIN_TOKEN: process.env['ADMIN_TOKEN'] } : {}),
};

const envMaxBytes = Number(process.env['MAX_UPLOAD_BYTES'] ?? 0);
const maxHttpBodyBytes =
  Number.isInteger(envMaxBytes) && envMaxBytes > 0
    ? Math.min(envMaxBytes, getMaxAllowedUploadBytes()) + 16_384
    : getMaxAllowedUploadBytes() + 16_384;

const gcIntervalHours = Number(process.env['GC_INTERVAL_HOURS'] ?? 0);
if (Number.isFinite(gcIntervalHours) && gcIntervalHours > 0) {
  const intervalMs = Math.max(1, gcIntervalHours) * 3_600_000;
  const runScheduledGc = () => {
    void runOrphanGc(workerEnv)
      .then((summary) => {
        console.log(
          `[media-worker] GC concluído: scanned=${summary.scannedPending} pinned=${summary.reconciledPinned} deleted=${summary.deletedExpired}`,
        );
      })
      .catch((err: unknown) => {
        console.error('[media-worker] Erro no GC agendado:', err);
      });
  };
  setInterval(runScheduledGc, intervalMs).unref();
}

const server = createServer((req, res) => {
  void (async () => {
    try {
      const webReq = await toWebRequest(req, origin, maxHttpBodyBytes);
      const webRes = await handleMediaRequest(webReq, workerEnv);
      await writeWebResponse(res, webRes);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: err.message }));
        return;
      }
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  })();
});

function handleShutdown(signal: string): void {
  console.log(`[media-worker] sinal ${signal} recebido; encerrando servidor...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

server.listen(port, host, () => {
  console.log(`[media-worker] Local R2/Blossom server ouvindo em ${origin} (dados em ${dataDir})`);
});
