import { describe, expect, it } from "vitest";
import app from "../src/index.js";
import { buildPaymentDiagnosticsReport } from "../src/env.js";

describe("v1.7 Speed, Conversion, Unbiased Funnel & Differentiator Upgrades", () => {
  it("renders Copy curl for $1 Prepaid Pass block on /buy-pass", async () => {
    const res = await app.fetch(new Request("https://nullclear.dev/buy-pass"), {
      ENVIRONMENT: "development"
    } as any);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Copy curl for $1 Prepaid Pass");
    expect(html).toContain("curlPassCmd");
    expect(html).toContain("Skip ~2.8s per-call x402 settlement");
  });

  it("exposes latency savings pitch and X-NullClear-Pass-Url on HTTP 402 Bazaar responses", async () => {
    const res = await app.fetch(
      new Request(
        "https://api.nullclear.dev/v1/bazaar/token-security?chain=solana&address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
      ),
      { ENVIRONMENT: "development" } as any
    );
    expect(res.status).toBe(402);
    expect(res.headers.get("X-NullClear-Pass-Url")).toBe("https://api.nullclear.dev/v1/pass/buy");
    const json = (await res.json()) as any;
    expect(json.paymentOptions?.prepaidPass?.description).toContain("2.8s");
    expect(json.paymentOptions?.batchScan?.endpoint).toContain("/v1/bazaar/scan-batch");
  });

  it("computes unbiased qualifiedFunnel excluding canonical anchors, bots, parameterless probes, and purged /g/* paths", () => {
    const now = Date.now();
    const dayMs = 86_400_000;
    const report = buildPaymentDiagnosticsReport({
      events: [
        // Canonical wSOL -> MUST be excluded from qualified callers
        {
          id: "e1",
          timestamp: now - 1000,
          host: "api.nullclear.dev",
          path: "/v1/bazaar/token-security",
          method: "GET",
          status: 402,
          actorType: "SDK_AGENT",
          country: "US",
          userAgent: "python-httpx/0.28.1",
          clientId: "ip:1.1.1.1",
          targetSubject: "solana:So11111111111111111111111111111111111111112",
          latencyMs: 1
        },
        // Parameterless probe -> MUST be excluded
        {
          id: "e2",
          timestamp: now - 2000,
          host: "api.nullclear.dev",
          path: "/v1/bazaar/token-security",
          method: "GET",
          status: 402,
          actorType: "SDK_AGENT",
          country: "AU",
          userAgent: "python-httpx/0.28.1",
          clientId: "ip:2.2.2.2",
          targetSubject: "/v1/bazaar/token-security",
          latencyMs: 1
        },
        // Purged /g/ssrf105a -> MUST be excluded
        {
          id: "e3",
          timestamp: now - 3000,
          host: "api.nullclear.dev",
          path: "/g/ssrf105a",
          method: "GET",
          status: 402,
          actorType: "SDK_AGENT",
          country: "US",
          userAgent: "axios/1.14.0",
          clientId: "ip:3.3.3.3",
          targetSubject: "solana:Ht6hyDNvSq3bG28i1SMmPUHCGb1SaZvhb6JJNYZ6pump",
          latencyMs: 1
        },
        // Real qualified pump.fun caller on Day 1 + Day 2 (D2+ repeat!)
        {
          id: "e4",
          timestamp: now - 5000,
          host: "api.nullclear.dev",
          path: "/v1/bazaar/token-security",
          method: "GET",
          status: 200,
          actorType: "SDK_AGENT",
          country: "US",
          userAgent: "rugshield-panel/1",
          clientId: "ip:4.4.4.4",
          targetSubject: "solana:Ht6hyDNvSq3bG28i1SMmPUHCGb1SaZvhb6JJNYZ6pump",
          latencyMs: 250
        },
        {
          id: "e5",
          timestamp: now - dayMs - 5000,
          host: "api.nullclear.dev",
          path: "/v1/bazaar/token-security",
          method: "GET",
          status: 402,
          actorType: "SDK_AGENT",
          country: "US",
          userAgent: "rugshield-panel/1",
          clientId: "ip:4.4.4.4",
          targetSubject: "solana:21zjHLCNjvkd356QZvZud9WHntd8TrEEkjtkevHjpump",
          latencyMs: 1
        }
      ] as any,
      freeTierRows: [],
      clearings: [],
      recentForensicScans: [],
      activePrepaidPasses: 1,
      totalPassCreditsRemaining: 200
    });

    expect(report.qualifiedFunnel.qualifiedCallers7d).toBe(1);
    expect(report.qualifiedFunnel.qualifiedUnpaid402Callers7d).toBe(1);
    expect(report.qualifiedFunnel.repeatQualifiedCallersD2Plus).toBe(1);
    expect(report.qualifiedFunnel.passConversionPct).toBe(100);
    expect(report.qualifiedFunnel.latencyByChain.solana.n).toBe(1);
    expect(report.qualifiedFunnel.latencyByChain.solana.p50Ms).toBe(250);
  });
});
