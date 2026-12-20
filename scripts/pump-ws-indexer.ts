/**
 * NullClear Free-Stream Pump.fun Creator & Graduation Indexer (Stockholm Fly.io ready)
 *
 * Reality-checked scope ($0/mo):
 * - Uses ONLY PumpPortal's FREE WebSocket streams over ONE multiplexed connection:
 *     - `subscribeNewToken` (new mint creation, creator wallet, initial dev buy)
 *     - `subscribeMigration` (bonding-curve graduation to PumpSwap/Raydium)
 * - Does NOT subscribe to paid `subscribeTokenTrade` / `subscribeAccountTrade` (0.01 SOL / 10k msgs).
 * - Batches creator stats in memory and flushes every 60s to disk JSON (and optionally an HTTP sink)
 *   to avoid D1 write-quota churn.
 *
 * Usage:
 *   npx tsx scripts/pump-ws-indexer.ts
 *   # Optional env:
 *   #   PUMP_STATE_PATH=./output/pump-creator-stats.json
 *   #   PUMP_FLUSH_INTERVAL_MS=60000
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PUMPPORTAL_WS_URL = "wss://pumpportal.fun/api/data";
const STATE_PATH = process.env.PUMP_STATE_PATH || path.join(process.cwd(), "output", "pump-creator-stats.json");
const FLUSH_INTERVAL_MS = Number(process.env.PUMP_FLUSH_INTERVAL_MS || 60_000);
const MAX_CREATORS = 20_000;
const MAX_MINT_LINKS = 25_000;

export interface CreatorStats {
  creator: string;
  launches: number;
  graduations: number;
  firstSeenMs: number;
  lastSeenMs: number;
  recentLaunchTimestamps: number[];
  recentMints: string[];
  totalInitialBuySol: number;
}

const creators = new Map<string, CreatorStats>();
const mintToCreator = new Map<string, string>();
let totalEvents = 0;
let dirty = false;

function loadState() {
  try {
    if (!fs.existsSync(STATE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(STATE_PATH, "utf8")) as {
      creators?: CreatorStats[];
      mintToCreator?: Record<string, string>;
    };
    for (const c of raw.creators || []) {
      creators.set(c.creator, c);
    }
    for (const [mint, creator] of Object.entries(raw.mintToCreator || {})) {
      mintToCreator.set(mint, creator);
    }
    console.log(`[pump-ws] Loaded ${creators.size} creators from ${STATE_PATH}`);
  } catch (err) {
    console.warn("[pump-ws] Failed to load prior state:", err);
  }
}

function flushState() {
  if (!dirty) return;
  dirty = false;

  // Bounded in-memory caps to stay tiny on a 512MB Fly.io VM
  if (creators.size > MAX_CREATORS) {
    const sorted = Array.from(creators.values()).sort((a, b) => a.lastSeenMs - b.lastSeenMs);
    const toDrop = sorted.slice(0, creators.size - MAX_CREATORS);
    for (const item of toDrop) creators.delete(item.creator);
  }
  if (mintToCreator.size > MAX_MINT_LINKS) {
    const excess = mintToCreator.size - MAX_MINT_LINKS;
    const iter = mintToCreator.keys();
    for (let i = 0; i < excess; i++) {
      const k = iter.next().value;
      if (k !== undefined) mintToCreator.delete(k);
    }
  }

  const outDir = path.dirname(STATE_PATH);
  fs.mkdirSync(outDir, { recursive: true });
  const recentMintMap: Record<string, string> = {};
  for (const [m, c] of Array.from(mintToCreator.entries()).slice(-10_000)) {
    recentMintMap[m] = c;
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    totalEvents,
    creatorCount: creators.size,
    creators: Array.from(creators.values()),
    mintToCreator: recentMintMap
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(payload));
  console.log(`[pump-ws] Flushed ${creators.size} creators (${totalEvents} total events) -> ${STATE_PATH}`);
}

export function handlePumpMessage(msg: Record<string, any>, nowMs = Date.now()) {
  if (!msg || typeof msg !== "object") return;
  const txType = String(msg.txType || "").toLowerCase();
  const mint = typeof msg.mint === "string" ? msg.mint : "";

  if (txType === "create" || (mint && typeof msg.traderPublicKey === "string" && typeof msg.initialBuy === "number")) {
    const creator = String(msg.traderPublicKey || "").trim();
    if (!creator || !mint) return;
    totalEvents += 1;
    dirty = true;

    mintToCreator.set(mint, creator);
    const existing = creators.get(creator) || {
      creator,
      launches: 0,
      graduations: 0,
      firstSeenMs: nowMs,
      lastSeenMs: nowMs,
      recentLaunchTimestamps: [],
      recentMints: [],
      totalInitialBuySol: 0
    };
    existing.launches += 1;
    existing.lastSeenMs = nowMs;
    const hourAgo = nowMs - 3_600_000;
    existing.recentLaunchTimestamps = [...existing.recentLaunchTimestamps.filter((t) => t >= hourAgo), nowMs].slice(-50);
    existing.recentMints = [...existing.recentMints, mint].slice(-10);
    const initSol = Number(msg.solAmount || 0);
    if (Number.isFinite(initSol) && initSol >= 0) {
      existing.totalInitialBuySol += initSol;
    }
    creators.set(creator, existing);
  } else if (txType === "migrate" || msg.pool === "pump-amm" || msg.pool === "raydium") {
    if (!mint) return;
    const creator = mintToCreator.get(mint);
    if (!creator) return;
    const existing = creators.get(creator);
    if (!existing) return;
    totalEvents += 1;
    dirty = true;
    existing.graduations += 1;
    existing.lastSeenMs = nowMs;
  }
}

async function connectLoop() {
  let backoffMs = 2_000;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await new Promise<void>((resolve, reject) => {
        // Node 22+ ships global WebSocket natively (single multiplexed connection per PumpPortal policy)
        const ws = new WebSocket(PUMPPORTAL_WS_URL);
        ws.addEventListener("open", () => {
          backoffMs = 2_000;
          console.log(`[pump-ws] Connected to ${PUMPPORTAL_WS_URL} (free streams only)`);
          ws.send(JSON.stringify({ method: "subscribeNewToken" }));
          ws.send(JSON.stringify({ method: "subscribeMigration" }));
        });
        ws.addEventListener("message", (event) => {
          try {
            const parsed = JSON.parse(String(event.data));
            handlePumpMessage(parsed);
          } catch {
            // ignore non-JSON frames
          }
        });
        ws.addEventListener("error", (err) => {
          reject(err);
        });
        ws.addEventListener("close", () => {
          console.warn("[pump-ws] Connection closed; reconnecting with backoff...");
          resolve();
        });
      });
    } catch (err) {
      console.warn("[pump-ws] Socket error:", err);
    }
    await new Promise((r) => setTimeout(r, backoffMs));
    backoffMs = Math.min(backoffMs * 2, 60_000);
  }
}

const isMainModule =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  loadState();
  setInterval(flushState, FLUSH_INTERVAL_MS);
  process.on("SIGINT", () => {
    flushState();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    flushState();
    process.exit(0);
  });
  void connectLoop();
}
