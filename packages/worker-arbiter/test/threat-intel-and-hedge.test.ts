import { afterEach, describe, expect, it, vi } from "vitest";
import {
  _setThreatIntelCacheForTest,
  isKnownScamAddress,
  syncThreatIntelFeed,
  THREAT_INTEL_KV_KEY,
  THREAT_INTEL_META_KEY
} from "../src/services/threat-intel.js";
import { postJsonRpcWithFailover } from "../src/services/forensics-chains.js";

function createMockKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    put: vi.fn(async (k: string, v: string) => {
      store.set(k, v);
    })
  };
}

describe("Threat-Intel KV Sync & Hedged RPC Racing", () => {
  afterEach(() => {
    _setThreatIntelCacheForTest(null);
    vi.restoreAllMocks();
  });

  it("syncs ScamSniffer addresses into one compact KV blob, respects 6h throttle, and normalizes addresses", async () => {
    const kv = createMockKv();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          "0x101CE0CEDD142F199C9EF61739AE59B6611A0FC0",
          "0x101ce0cedd142f199c9ef61739ae59b6611a0fc0", // duplicate
          "not-an-address",
          "0x43412801d29861ecc4c4d86e5becfd16af86a67b"
        ]),
        { status: 200 }
      )
    );

    const first = await syncThreatIntelFeed({ NULLCLEAR_CACHE: kv } as any);
    expect(first.synced).toBe(true);
    expect(first.count).toBe(2);
    expect(kv.store.has(THREAT_INTEL_KV_KEY)).toBe(true);
    expect(kv.store.has(THREAT_INTEL_META_KEY)).toBe(true);

    // Second call within 6h must skip fetch cleanly
    const second = await syncThreatIntelFeed({ NULLCLEAR_CACHE: kv } as any);
    expect(second.synced).toBe(false);
    expect(second.reason).toBe("FRESH");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Lookup works case-insensitively in <1ms
    expect(await isKnownScamAddress("0x101CE0CEDD142F199C9EF61739AE59B6611A0FC0", { NULLCLEAR_CACHE: kv } as any)).toBe(true);
    expect(await isKnownScamAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", { NULLCLEAR_CACHE: kv } as any)).toBe(false);
  });

  it("does not trigger fallback when primary RPC responds faster than hedge delay", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("primary")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x2" }), { status: 200 });
    });

    const res = await postJsonRpcWithFailover(
      ["https://primary.test", "https://secondary.test"],
      { jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] },
      1500,
      350
    );
    expect(res?.rpcUrl).toBe("https://primary.test");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("hedges to secondary RPC when primary stalls past hedgeDelayMs and cancels loser", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).includes("slow-primary")) {
        return new Promise<Response>((_, reject) => {
          const t = setTimeout(() => reject(new Error("too slow")), 1500);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(t);
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0xabc" }), { status: 200 });
    });

    const start = Date.now();
    const res = await postJsonRpcWithFailover(
      ["https://slow-primary.test", "https://fast-secondary.test"],
      { jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] },
      1500,
      80
    );
    const elapsed = Date.now() - start;
    expect(res?.rpcUrl).toBe("https://fast-secondary.test");
    expect(elapsed).toBeLessThan(600);
  });
});
