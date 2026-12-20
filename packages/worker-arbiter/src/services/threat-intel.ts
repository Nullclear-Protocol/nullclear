import type { Env } from "../env.js";

/**
 * Open-source EVM drainer/scam address threat feed (ScamSniffer `blacklist/address.json`).
 *
 * Reality-checked sizing (2026-12-20):
 * - `scamsniffer/scam-database/blacklist/address.json`: ~119 KB JSON array (~2.4k addresses), updated daily.
 * - Intentionally NOT loading `domains.json` (9.15 MB) or MetaMask `config.json` (3.82 MB) into hot Worker RAM
 *   to keep cold-start CPU/memory minimal.
 */
export const SCAMSNIFFER_ADDRESSES_URL =
  "https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/address.json";
export const THREAT_INTEL_KV_KEY = "threat_intel:scamsniffer_addresses_v1";
export const THREAT_INTEL_META_KEY = "threat_intel:scamsniffer_meta_v1";
const SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours (4 fetches/day max)
const ISOLATE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes in-isolate Set cache
const ISOLATE_MISS_CACHE_TTL_MS = 60 * 1000; // 1 minute negative cache to avoid hammering unseeded KV

let cachedSet: Set<string> | null = null;
let cachedAtMs = 0;
let cachedTtlMs = ISOLATE_CACHE_TTL_MS;
let inflightLoad: Promise<Set<string>> | null = null;

/**
 * Syncs ScamSniffer drainer addresses into a single compact KV blob (at most once every 6h).
 * Safe to invoke from the existing 15-minute Cloudflare Worker cron trigger.
 */
export async function syncThreatIntelFeed(
  env?: Env["Bindings"],
  options?: { force?: boolean }
): Promise<{ synced: boolean; count: number; reason?: string }> {
  const kv = env?.NULLCLEAR_CACHE || env?.KV;
  if (!kv) {
    return { synced: false, count: 0, reason: "NO_KV_BINDING" };
  }

  try {
    if (!options?.force) {
      const metaRaw = await kv.get(THREAT_INTEL_META_KEY);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw) as { syncedAt?: number; count?: number };
        if (typeof meta.syncedAt === "number" && Date.now() - meta.syncedAt < SYNC_INTERVAL_MS) {
          return { synced: false, count: meta.count || 0, reason: "FRESH" };
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch(SCAMSNIFFER_ADDRESSES_URL, {
        headers: { Accept: "application/json", "User-Agent": "NullClear-ThreatSync/1.0" },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      return { synced: false, count: 0, reason: `HTTP_${res.status}` };
    }

    const rawList = await res.json();
    if (!Array.isArray(rawList)) {
      return { synced: false, count: 0, reason: "INVALID_FORMAT" };
    }

    const normalized = Array.from(
      new Set(
        rawList
          .filter((item): item is string => typeof item === "string")
          .map((addr) => addr.trim().toLowerCase())
          .filter((addr) => /^0x[a-f0-9]{40}$/.test(addr))
      )
    );

    if (normalized.length === 0) {
      return { synced: false, count: 0, reason: "EMPTY_LIST" };
    }

    await Promise.all([
      kv.put(THREAT_INTEL_KV_KEY, JSON.stringify(normalized), { expirationTtl: 7 * 86400 }),
      kv.put(
        THREAT_INTEL_META_KEY,
        JSON.stringify({ syncedAt: Date.now(), count: normalized.length, source: "scamsniffer" }),
        { expirationTtl: 7 * 86400 }
      )
    ]);

    cachedSet = new Set(normalized);
    cachedAtMs = Date.now();
    cachedTtlMs = ISOLATE_CACHE_TTL_MS;
    return { synced: true, count: normalized.length };
  } catch (err: any) {
    return { synced: false, count: 0, reason: err?.message || "SYNC_ERROR" };
  }
}

export async function loadScamSnifferAddressSet(env?: Env["Bindings"]): Promise<Set<string>> {
  if (cachedSet && Date.now() - cachedAtMs < cachedTtlMs) {
    return cachedSet;
  }

  const kv = env?.NULLCLEAR_CACHE || env?.KV;
  if (!kv) {
    return cachedSet || new Set();
  }

  if (inflightLoad) {
    return inflightLoad;
  }

  inflightLoad = (async () => {
    try {
      const raw = await kv.get(THREAT_INTEL_KV_KEY);
      if (!raw) {
        cachedSet = new Set();
        cachedAtMs = Date.now();
        cachedTtlMs = ISOLATE_MISS_CACHE_TTL_MS;
        return cachedSet;
      }
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) {
        cachedSet = new Set();
        cachedAtMs = Date.now();
        cachedTtlMs = ISOLATE_MISS_CACHE_TTL_MS;
        return cachedSet;
      }
      cachedSet = new Set(
        list.filter((a): a is string => typeof a === "string").map((a) => a.toLowerCase())
      );
      cachedAtMs = Date.now();
      cachedTtlMs = ISOLATE_CACHE_TTL_MS;
      return cachedSet;
    } catch {
      return cachedSet || new Set();
    } finally {
      inflightLoad = null;
    }
  })();

  return inflightLoad;
}

export async function isKnownScamAddress(
  address: string | null | undefined,
  env?: Env["Bindings"]
): Promise<boolean> {
  if (!address) return false;
  const norm = address.trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(norm)) return false;
  const set = await loadScamSnifferAddressSet(env);
  return set.has(norm);
}

/** Test-only helper to prime or clear the in-isolate threat-intel cache cleanly. */
export function _setThreatIntelCacheForTest(addresses: string[] | null): void {
  cachedSet = addresses ? new Set(addresses.map((a) => a.toLowerCase())) : null;
  cachedAtMs = addresses ? Date.now() : 0;
  cachedTtlMs = ISOLATE_CACHE_TTL_MS;
  inflightLoad = null;
}
