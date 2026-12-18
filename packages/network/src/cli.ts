import type { RelayInfraLimits } from '@sintetizing/wire';
import { LocalNostrRelay } from './local-relay.js';

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (!raw?.trim()) {
    return undefined;
  }
  const n = Number(raw.trim());
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function parseCsvEnv(raw: string | undefined): string[] | undefined {
  if (!raw?.trim()) {
    return undefined;
  }
  const items = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return items.length > 0 ? items : undefined;
}

const port = Number(process.env['PORT'] ?? 8080);
const host = process.env['HOST']?.trim() || undefined;
const dataDir = process.env['DATA_DIR'] ?? './nostr-relay-data';
const allowedCommunities = parseCsvEnv(process.env['ALLOWED_COMMUNITIES']);
const allowedOrigins = parseCsvEnv(process.env['ALLOWED_ORIGINS']);

const limitsOverrides: Partial<RelayInfraLimits> = {
  ...(parsePositiveInt(process.env['RELAY_MAX_CONN_PER_IP']) !== undefined
    ? { maxConnectionsPerIp: parsePositiveInt(process.env['RELAY_MAX_CONN_PER_IP'])! }
    : {}),
  ...(parsePositiveInt(process.env['RELAY_MAX_EVENTS_PER_MIN_IP']) !== undefined
    ? { maxEventsPerMinPerIp: parsePositiveInt(process.env['RELAY_MAX_EVENTS_PER_MIN_IP'])! }
    : {}),
  ...(parsePositiveInt(process.env['RELAY_MAX_BYTES_PER_MIN_IP']) !== undefined
    ? { maxBytesPerMinPerIp: parsePositiveInt(process.env['RELAY_MAX_BYTES_PER_MIN_IP'])! }
    : {}),
  ...(parsePositiveInt(process.env['RELAY_MAX_EVENTS_PER_MIN_PUB']) !== undefined
    ? { maxEventsPerMinPerPub: parsePositiveInt(process.env['RELAY_MAX_EVENTS_PER_MIN_PUB'])! }
    : {}),
  ...(parsePositiveInt(process.env['RELAY_MAX_SUBS_PER_CONN']) !== undefined
    ? { maxSubscriptionsPerConn: parsePositiveInt(process.env['RELAY_MAX_SUBS_PER_CONN'])! }
    : {}),
  ...(parsePositiveInt(process.env['RELAY_IDLE_TIMEOUT_MS']) !== undefined
    ? { idleTimeoutMs: parsePositiveInt(process.env['RELAY_IDLE_TIMEOUT_MS'])! }
    : {}),
  ...(parsePositiveInt(process.env['RELAY_MAX_FUTURE_SKEW_SEC']) !== undefined
    ? { maxFutureSkewSec: parsePositiveInt(process.env['RELAY_MAX_FUTURE_SKEW_SEC'])! }
    : {}),
};

const relay = new LocalNostrRelay({
  port,
  ...(host ? { host } : {}),
  dataDir,
  limits: limitsOverrides,
  ...(allowedCommunities ? { allowedCommunities } : {}),
  ...(allowedOrigins ? { allowedOrigins } : {}),
  onLog: (msg) => console.log(msg),
});

let shuttingDown = false;
function handleShutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[sintetize-nostr-relay] sinal ${signal} recebido; encerrando com segurança...`);
  void relay.stop().finally(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

relay
  .start()
  .then((boundPort) => {
    const label = host ?? 'localhost (IPv4+IPv6)';
    console.log(
      `[sintetize-nostr-relay] ativo em ws://${label}:${boundPort} (health: http://localhost:${boundPort}/health, dados: ${dataDir})`,
    );
  })
  .catch((err: unknown) => {
    console.error('[sintetize-nostr-relay] erro ao iniciar:', err);
    process.exit(1);
  });
