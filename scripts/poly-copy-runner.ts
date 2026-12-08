#!/usr/bin/env tsx
/**
 * NullClear Poly — Local Non-Custodial $100 Guarded Copy-Runner
 *
 * ZERO-CUSTODY ARCHITECTURE:
 * - Your Polygon private key (POLY_PRIVATE_KEY) stays 100% local in `.env.poly-runner`
 *   and is NEVER transmitted to NullClear servers.
 * - Watches the top Grade-A/B copyable whales from https://nullclear.com/api/poly/leaderboard
 *   (or explicit POLY_WATCH_WHALES).
 * - Polls Polymarket Data API V2 every 10s, checks live CLOB V2 book, and routes every
 *   candidate trade through NullClear's EIP-712 Policy Co-Signer (`POST /api/poly/terminal/execute`).
 * - Every ALLOWED and BLOCKED decision creates a public receipt (`https://nullclear.dev/receipt/<id>`)
 *   and logs blocked traps into the Dodged Bullets Counterfactual Ledger + `output/poly-copy-journal.md`.
 *
 * Usage:
 *   Paper Mode (safe default, zero funds):
 *     npx tsx scripts/poly-copy-runner.ts
 *   Live Mode ($100 Polygon wallet — requires @polymarket/clob-client + local POLY_PRIVATE_KEY):
 *     POLY_RUNNER_MODE=live npx tsx scripts/poly-copy-runner.ts
 *   Print ready-to-tweet Build-in-Public summary:
 *     npx tsx scripts/poly-copy-runner.ts --summary
 */

import fs from "node:fs";
import path from "node:path";
import { floorToTickSize, normalizePolymarketCategory } from "@nullclear/shared";

// ============================================================================
// Configuration (override via environment variables or `.env.poly-runner`)
// ============================================================================

function loadLocalEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadLocalEnvFile(path.resolve(process.cwd(), ".env.poly-runner"));

const CONFIG = {
  nullclearBaseUrl: (process.env.NULLCLEAR_BASE_URL || "https://nullclear.com").replace(/\/$/, ""),
  mode: (process.env.POLY_RUNNER_MODE || "paper").toLowerCase() === "live" ? ("live" as const) : ("paper" as const),
  userId: process.env.POLY_RUNNER_USER_ID || "nullclear_100_experiment",
  walletAddress: (process.env.POLY_WALLET_ADDRESS || "").trim().toLowerCase(),
  funderAddress: (process.env.POLY_FUNDER_ADDRESS || "").trim(),
  signatureType: Number(process.env.POLY_SIGNATURE_TYPE ?? 0), // 0=EOA, 1=POLY_PROXY, 2=GNOSIS_SAFE, 3=POLY_1271
  privateKey: (process.env.POLY_PRIVATE_KEY || "").trim(),
  // Hard $100 bankroll risk guardrails enforced by NullClear EIP-712 Policy Co-Signer
  bankrollUsd: Number(process.env.POLY_BANKROLL_USD || 100),
  tradeSizeUsd: Number(process.env.POLY_TRADE_SIZE_USD || 8),
  maxTradeUsd: Number(process.env.POLY_MAX_TRADE_USD || 10),
  maxDailySpendUsd: Number(process.env.POLY_MAX_DAILY_SPEND_USD || 30),
  maxDailyLossUsd: Number(process.env.POLY_MAX_DAILY_LOSS_USD || 18),
  maxSlippageCents: Number(process.env.POLY_MAX_SLIPPAGE_CENTS || 2.0),
  maxSpreadCents: Number(process.env.POLY_MAX_SPREAD_CENTS || 5.0),
  maxFeeDragPct: Number(process.env.POLY_MAX_FEE_DRAG_PCT || 3.5),
  minWhaleNotionalUsd: Number(process.env.POLY_MIN_WHALE_NOTIONAL_USD || 150),
  minEntryPrice: Number(process.env.POLY_MIN_ENTRY_PRICE || 0.20),
  maxEntryPrice: Number(process.env.POLY_MAX_ENTRY_PRICE || 0.85),
  // Tier-1 Elite Sensitivity (Grade A / score >= 90) vs stricter Tier-2 Secondary (Grade B / 72-89)
  eliteMinScore: Number(process.env.POLY_ELITE_MIN_SCORE || 90),
  eliteMinEntryPrice: Number(process.env.POLY_ELITE_MIN_ENTRY_PRICE || 0.15),
  eliteMaxEntryPrice: Number(process.env.POLY_ELITE_MAX_ENTRY_PRICE || 0.88),
  tier2MinEntryPrice: Number(process.env.POLY_TIER2_MIN_ENTRY_PRICE || 0.25),
  tier2MaxEntryPrice: Number(process.env.POLY_TIER2_MAX_ENTRY_PRICE || 0.82),
  eliteMinWhaleNotionalUsd: Number(process.env.POLY_ELITE_MIN_WHALE_NOTIONAL_USD || 100),
  eliteMakerMaxSlippageCents: Number(process.env.POLY_ELITE_MAKER_MAX_SLIP_CENTS || 3.0),
  eliteMakerMaxSpreadCents: Number(process.env.POLY_ELITE_MAKER_MAX_SPREAD_CENTS || 8.0),
  eliteMakerEntryTtlMs: Math.max(60_000, Number(process.env.POLY_ELITE_MAKER_TTL_SEC || 720) * 1000),
  eliteDrySpellMakerTtlMs: Math.max(60_000, Number(process.env.POLY_ELITE_DRY_MAKER_TTL_SEC || 900) * 1000),
  minCopyabilityScore: Number(process.env.POLY_MIN_SCORE || 72),
  mirrorWhaleSells: (process.env.POLY_MIRROR_WHALE_SELLS ?? "true").toLowerCase() !== "false",
  allowSports: (process.env.POLY_ALLOW_SPORTS ?? "false").toLowerCase() === "true",
  makerEntryTtlMs: Math.max(60_000, Number(process.env.POLY_MAKER_ENTRY_TTL_SEC || 300) * 1000),
  takeProfitPct: Number(process.env.POLY_TAKE_PROFIT_PCT || 38),
  takeProfitHighProb: Number(process.env.POLY_TAKE_PROFIT_HIGH_PROB || 0.88),
  activeWhalesCap: Number(process.env.POLY_ACTIVE_WHALES_CAP || 7),
  maxWhalesCap: Number(process.env.POLY_MAX_WHALES_CAP || 8),
  drySpellExpandHours: Number(process.env.POLY_DRY_SPELL_EXPAND_HOURS || 4),
  drySpellFallbackExpandHours: Number(process.env.POLY_DRY_SPELL_FALLBACK_HOURS || 12),
  drySpellMinPromoteScore: Number(process.env.POLY_DRY_SPELL_MIN_SCORE || 85),
  topWhalesCount: Number(process.env.POLY_TOP_WHALES_COUNT || 7),
  pollIntervalMs: Math.max(5000, Number(process.env.POLY_POLL_INTERVAL_MS || 10_000)),
  explicitWhales: (process.env.POLY_WATCH_WHALES || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^0x[a-f0-9]{40}$/.test(s)),
  statePath: path.resolve(process.cwd(), "output/poly-copy-runner-state.json"),
  journalPath: path.resolve(process.cwd(), "output/poly-copy-journal.md")
};

// Known inactive demo presets (kept minimal so real active Polymarket whales are never banned)
const SEED_DEMO_ADDRESSES = new Set([
  "0x56687bf447db6ffa42ffe2204a05edaa20f55839",
  "0x16b29c50f2439faf627209b1ac0c7bbddaa8a881",
  "0xee00ba338c59557141789b127927a55f5cc5cea1"
]);

const EXCLUDED_WHALES = new Set([
  "0xad5353afe30c2da57709e2704ef3ccdcf67eef24", // xtxpleasecallme (multi-leg live sports hedger / 84% arb)
  "0x942e79166821f3f4e67872e44f1672fcccd2be27", // smallreceipt (98.5c bond farmer)
  "0xd32ce89f16509d3c8f8b5e9750305a5b2bc2a4c2", // 99c NegRisk Fed basket arber
  "0xc1b5f266564e6d4907cf84bdf5a8f91621ef5d85", // kaxel78 (NegRisk conversion arber — Avengers leak)
  "0x5a218c7ad04135830a45c41aaed7294df7809318", // balthazar (23% NegRisk conversion/merge arber)
  "0xaa6c296af0ceea224b56fb7ee1e9cab1ccabe2d0", // ax2026 (degraded Grade C/61; 65% live sports props + whale taker rebates)
  "0xec1fe51724fefc0b238514e88837dbcaa07bd325", // 0xec1f (degraded Grade F/0; negative copier EV)
  "0xc023bee917480fed315d186a7b223f33c09a0fe8", // 72% merge/conversion arber
  "0x2e4136fcb9692ff74a519008f4d489201ed683cc", // kovolsky (22% conversion arber)
  "0xa19cbababc312f9df185e49d7004c249ed1ade6b", // Tokor (persistent BTC NegRisk CONVERSION/MERGE arber)
  "0x76eca4109d0dfe8649d5e3861dfccac67ae7d630"  // hqb.prediction (12-leg hedged BTC ladder, ~12% directional)
]);

interface RunnerJournalEntry {
  ts: number;
  mode: "paper" | "live";
  whaleName: string;
  whaleAddress: string;
  marketTitle: string;
  category: string;
  side: "BUY" | "SELL";
  whalePrice: number;
  liveAsk: number;
  sizeUsd: number;
  verdict: "ALLOWED" | "BLOCKED";
  rejectionCode: string | null;
  feeUsd: number;
  slippageCents: number;
  combinedDragPct: number;
  receiptUrl: string;
  clobOrderId?: string | null;
}

interface PositionOrigin {
  whaleAddress: string;
  whaleName: string;
  conditionId: string;
  whaleInitialShares: number;
  entryPrice: number;
  enteredAt: number;
}

interface PendingMakerEntry {
  orderId: string;
  assetId: string;
  marketTitle: string;
  createdAt: number;
  ttlMs?: number;
}

interface RunnerState {
  startedAt: number;
  lastFillAt?: number;
  seenTradeIds: string[];
  warmStartedWhales?: string[];
  enteredAssetIds?: string[];
  exitedAssetIds?: string[];
  tpOrderAssetIds?: string[];
  positionOrigins?: Record<string, PositionOrigin>;
  consensusSignals?: Record<string, { whales: string[]; lastSeenAt: number }>;
  pendingMakerEntries?: PendingMakerEntry[];
  entries: RunnerJournalEntry[];
}

function loadState(): RunnerState {
  try {
    if (fs.existsSync(CONFIG.statePath)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG.statePath, "utf8")) as RunnerState;
      return {
        startedAt: parsed.startedAt || Date.now(),
        lastFillAt: parsed.lastFillAt || Date.now(),
        seenTradeIds: Array.isArray(parsed.seenTradeIds) ? parsed.seenTradeIds : [],
        warmStartedWhales: Array.isArray(parsed.warmStartedWhales) ? parsed.warmStartedWhales : [],
        enteredAssetIds: Array.isArray(parsed.enteredAssetIds) ? parsed.enteredAssetIds : [],
        exitedAssetIds: Array.isArray(parsed.exitedAssetIds) ? parsed.exitedAssetIds : [],
        tpOrderAssetIds: Array.isArray(parsed.tpOrderAssetIds) ? parsed.tpOrderAssetIds : [],
        positionOrigins: parsed.positionOrigins && typeof parsed.positionOrigins === "object" ? parsed.positionOrigins : {},
        consensusSignals: parsed.consensusSignals && typeof parsed.consensusSignals === "object" ? parsed.consensusSignals : {},
        pendingMakerEntries: Array.isArray(parsed.pendingMakerEntries) ? parsed.pendingMakerEntries : [],
        entries: Array.isArray(parsed.entries) ? parsed.entries : []
      };
    }
  } catch {}
  return {
    startedAt: Date.now(),
    lastFillAt: Date.now(),
    seenTradeIds: [],
    warmStartedWhales: [],
    enteredAssetIds: [],
    exitedAssetIds: [],
    tpOrderAssetIds: [],
    positionOrigins: {},
    consensusSignals: {},
    pendingMakerEntries: [],
    entries: []
  };
}

function saveState(state: RunnerState): void {
  fs.mkdirSync(path.dirname(CONFIG.statePath), { recursive: true });
  state.seenTradeIds = state.seenTradeIds.slice(-3000);
  state.enteredAssetIds = (state.enteredAssetIds || []).slice(-500);
  if (state.consensusSignals) {
    const cutoff = Date.now() - 48 * 3_600_000;
    for (const [k, v] of Object.entries(state.consensusSignals)) {
      if (!v || v.lastSeenAt < cutoff) delete state.consensusSignals[k];
    }
  }
  fs.writeFileSync(CONFIG.statePath, JSON.stringify(state, null, 2), "utf8");
}

function appendJournalMarkdown(entry: RunnerJournalEntry): void {
  fs.mkdirSync(path.dirname(CONFIG.journalPath), { recursive: true });
  if (!fs.existsSync(CONFIG.journalPath)) {
    fs.writeFileSync(
      CONFIG.journalPath,
      `# NullClear Poly — $100 Guarded Copy-Runner Public Journal\n\n| Time (UTC) | Mode | Whale | Market | Whale -> Ask | Drag | Verdict | Receipt |\n| :--- | :---: | :--- | :--- | :---: | :---: | :--- | :--- |\n`,
      "utf8"
    );
  }
  const timeIso = new Date(entry.ts).toISOString().replace("T", " ").slice(0, 19);
  const verdictLabel =
    entry.verdict === "ALLOWED"
      ? entry.mode === "live"
        ? entry.clobOrderId
          ? `LIVE FILLED (${entry.clobOrderId.slice(0, 10)})`
          : `ALLOWED (LIVE_SUBMIT_ERR)`
        : `ALLOWED (PAPER)`
      : `BLOCKED (${entry.rejectionCode || "POLICY"})`;
  const row = `| ${timeIso} | ${entry.mode.toUpperCase()} | ${entry.whaleName} | ${entry.marketTitle.replace(/\|/g, "/").slice(0, 52)} | ${(entry.whalePrice * 100).toFixed(1)}c -> ${(entry.liveAsk * 100).toFixed(1)}c | ${entry.combinedDragPct.toFixed(2)}% | ${verdictLabel} | [Proof](${entry.receiptUrl}) |\n`;
  fs.appendFileSync(CONFIG.journalPath, row, "utf8");
}

function printPublicSummary(state: RunnerState): void {
  const allowed = state.entries.filter((e) => e.verdict === "ALLOWED");
  const blocked = state.entries.filter((e) => e.verdict === "BLOCKED");
  const avoidedFrictionUsd = blocked.reduce((sum, e) => {
    const slipCost = e.liveAsk > 0 ? (e.sizeUsd / e.liveAsk) * (e.slippageCents / 100) : 0;
    return sum + e.feeUsd + slipCost;
  }, 0);
  const daysRunning = Math.max(1, Math.ceil((Date.now() - state.startedAt) / 86_400_000));
  const latestProof = state.entries[state.entries.length - 1]?.receiptUrl || "https://nullclear.com/leaderboard";

  console.log("\n=== BUILD-IN-PUBLIC X UPDATE (<= 260 CHARS) ===\n");
  console.log(
    `Day ${daysRunning} running $${CONFIG.bankrollUsd} on NullClear Polymarket Guard (${CONFIG.mode.toUpperCase()}):\n\n` +
      `Signals checked: ${state.entries.length}\n` +
      `Guarded fills: ${allowed.length}\n` +
      `Bad fee/slippage traps blocked: ${blocked.length} ($${avoidedFrictionUsd.toFixed(2)} copy-tax dodged)\n\n` +
      `Latest cryptographic receipt:\n${latestProof}\n`
  );
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 7000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        "User-Agent": "NullClear-CopyRunner/1.0",
        ...(init?.headers || {})
      },
      signal: controller.signal
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface WatchedWhaleTarget {
  address: string;
  displayName: string;
  grade: string;
  score: number;
}

function isEliteWhale(w: Pick<WatchedWhaleTarget, "grade" | "score">): boolean {
  return Number(w.score || 0) >= CONFIG.eliteMinScore && String(w.grade || "").toUpperCase() === "A";
}

async function resolveTopWhales(): Promise<WatchedWhaleTarget[]> {
  const lb = await fetchJson<{
    success: boolean;
    whales: Array<{
      address: string;
      displayName: string;
      copyabilityGrade: string;
      copyabilityScore: number;
      redFlagCount: number;
      netCopierPnlUsd?: number;
      resolvedWinRatePct?: number | null;
    }>;
  }>(`${CONFIG.nullclearBaseUrl}/api/poly/leaderboard?limit=100`);

  const byAddr = new Map(
    (lb?.whales || []).map((w) => [w.address.toLowerCase(), w])
  );

  if (CONFIG.explicitWhales.length > 0) {
    const resolved: WatchedWhaleTarget[] = [];
    for (const addr of CONFIG.explicitWhales) {
      if (EXCLUDED_WHALES.has(addr) || SEED_DEMO_ADDRESSES.has(addr)) continue;
      let meta = byAddr.get(addr);
      if (!meta) {
        // Never blindly default missing whales to score 100 — fetch live NullClear audit
        const liveAudit = await fetchJson<{
          success: boolean;
          whale?: {
            displayName: string;
            copyabilityGrade: string;
            copyabilityScore: number;
            netCopierPnlUsd?: number;
            report?: { redFlags?: any[]; whaleArchetype?: string };
          };
        }>(`${CONFIG.nullclearBaseUrl}/api/poly/whale/${encodeURIComponent(addr)}`);
        if (liveAudit?.whale) {
          meta = {
            address: addr,
            displayName: liveAudit.whale.displayName,
            copyabilityGrade: liveAudit.whale.copyabilityGrade,
            copyabilityScore: liveAudit.whale.copyabilityScore,
            redFlagCount: liveAudit.whale.report?.redFlags?.length ?? 0,
            netCopierPnlUsd: liveAudit.whale.netCopierPnlUsd,
            whaleArchetype: liveAudit.whale.report?.whaleArchetype
          } as any;
        }
      }
      if (!meta) {
        console.log(`[WATCHLIST SKIP] ${addr} unavailable on NullClear audit — skipping instead of defaulting score.`);
        continue;
      }
      const archetype = (meta as any).whaleArchetype;
      if (archetype && archetype !== "DIRECTIONAL_ALPHA") {
        console.log(`[WATCHLIST DROP ARCHETYPE] ${meta.displayName} (${addr}) classified as ${archetype} (only DIRECTIONAL_ALPHA allowed)`);
        continue;
      }
      if (meta.copyabilityScore < CONFIG.minCopyabilityScore) {
        console.log(
          `[WATCHLIST DROP] ${meta.displayName} (${addr}) degraded to Grade ${meta.copyabilityGrade}/${meta.copyabilityScore} (< ${CONFIG.minCopyabilityScore})`
        );
        continue;
      }
      resolved.push({
        address: addr,
        displayName: meta.displayName || `${addr.slice(0, 6)}...${addr.slice(-4)}`,
        grade: meta.copyabilityGrade || "B",
        score: meta.copyabilityScore
      });
    }
    return resolved;
  }

  const eligible = (lb?.whales || []).filter(
    (w) =>
      !SEED_DEMO_ADDRESSES.has(w.address.toLowerCase()) &&
      !EXCLUDED_WHALES.has(w.address.toLowerCase()) &&
      (!(w as any).whaleArchetype || (w as any).whaleArchetype === "DIRECTIONAL_ALPHA") &&
      (w.copyabilityGrade === "A" || w.copyabilityGrade === "B") &&
      w.copyabilityScore >= CONFIG.minCopyabilityScore &&
      w.redFlagCount <= 1
  );

  return eligible.slice(0, CONFIG.topWhalesCount).map((w) => ({
    address: w.address.toLowerCase(),
    displayName: w.displayName,
    grade: w.copyabilityGrade,
    score: w.copyabilityScore
  }));
}

async function syncNullClearPolicy(): Promise<void> {
  await fetchJson(`${CONFIG.nullclearBaseUrl}/api/poly/policy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId: CONFIG.walletAddress || CONFIG.userId,
      walletAddress: CONFIG.walletAddress || undefined,
      mode: CONFIG.mode,
      maxTradeUsd: CONFIG.maxTradeUsd,
      maxDailySpendUsd: CONFIG.maxDailySpendUsd,
      maxDailyLossUsd: CONFIG.maxDailyLossUsd,
      maxSlippageCents: CONFIG.maxSlippageCents,
      maxFeeDragPct: CONFIG.maxFeeDragPct,
      makerOnlyMode: false,
      allowedCategories: [
        "geopolitics",
        "politics",
        "economics",
        "finance",
        ...(CONFIG.allowSports ? ["sports"] : []),
        "tech",
        "elections",
        "culture",
        "weather",
        "mentions",
        "crypto",
        "other"
      ],
      blockedCategories: CONFIG.allowSports ? ["crypto_short", "combos"] : ["crypto_short", "combos", "sports"],
      active: true
    })
  });
}

/**
 * Optional local non-custodial CLOB order submission for `POLY_RUNNER_MODE=live`.
 * Requires installing `@polymarket/clob-client` + `ethers` locally and setting `POLY_PRIVATE_KEY`
 * in `.env.poly-runner` (never leaves your local machine).
 */
let cachedClobClient: any = null;

async function getClobClient(): Promise<{ Side: any; OrderType: any; client: any }> {
  if (!cachedClobClient) {
    // Dynamic import so Paper Mode works with zero extra packages installed
    const [
      { ClobClient, Side, OrderType },
      { createWalletClient, getAddress, http },
      { privateKeyToAccount },
      { polygon }
    ] = await Promise.all([
      import("@polymarket/clob-client-v2" as any),
      import("viem" as any),
      import("viem/accounts" as any),
      import("viem/chains" as any)
    ]);
    const pk = CONFIG.privateKey.startsWith("0x") ? CONFIG.privateKey : `0x${CONFIG.privateKey}`;
    const signer = createWalletClient({
      account: privateKeyToAccount(pk),
      chain: polygon,
      transport: http("https://polygon-bor-rpc.publicnode.com")
    });
    const checksummedFunder = CONFIG.funderAddress ? getAddress(CONFIG.funderAddress) : undefined;
    const baseClient = new ClobClient({
      host: "https://clob.polymarket.com",
      chain: 137,
      signer,
      useServerTime: true,
      retryOnError: true
    });
    const creds = await baseClient.createOrDeriveApiKey();
    const client = new ClobClient({
      host: "https://clob.polymarket.com",
      chain: 137,
      signer,
      creds,
      signatureType: CONFIG.signatureType,
      funderAddress: checksummedFunder,
      useServerTime: true,
      retryOnError: true
    });
    // Sync live server order version (V2/V3) before first order submission
    if (typeof client.getVersion === "function") {
      await client.getVersion().catch(() => {});
    }
    cachedClobClient = { Side, OrderType, client };
  }
  return cachedClobClient;
}

async function submitLocalClobOrder(params: {
  tokenId: string;
  side: "BUY" | "SELL";
  price: number;
  sizeUsd: number;
  tickSize: number;
  exactShares?: number;
  minOrderSize?: number;
  postOnly?: boolean;
}): Promise<{ ok: boolean; orderId?: string; error?: string }> {
  if (!CONFIG.privateKey) {
    return { ok: false, error: "POLY_PRIVATE_KEY missing in local .env.poly-runner" };
  }
  try {
    const { Side, OrderType, client } = await getClobClient();
    const flooredPrice = floorToTickSize(params.price, params.tickSize);
    const minShares = Math.max(5, Number(params.minOrderSize || 5));
    // Always FLOOR exactShares on SELL (never toFixed round-up and NEVER fall through to >= minShares above held balance)
    let shares: number;
    if (params.side === "SELL" && typeof params.exactShares === "number") {
      shares = Math.floor(params.exactShares * 100) / 100;
      if (shares < minShares) {
        return {
          ok: false,
          error: `Held balance (${shares} sh) below market min_order_size (${minShares} sh)`
        };
      }
    } else {
      // On taker BUYs, Polymarket deducts fees in outcome shares; pad minShares by 3% so we never receive 4.94 < 5 unsellable dust
      const minBuyShares = params.postOnly ? minShares : Math.ceil(minShares * 1.03 * 100) / 100;
      shares =
        typeof params.exactShares === "number" && params.exactShares >= minBuyShares
          ? Math.floor(params.exactShares * 100) / 100
          : Math.max(minBuyShares, Math.floor((params.sizeUsd / flooredPrice) * 100) / 100);
    }

    const resp = await client.createAndPostOrder(
      {
        tokenID: params.tokenId,
        price: flooredPrice,
        size: shares,
        side: params.side === "BUY" ? Side.BUY : Side.SELL
      },
      undefined,
      OrderType.GTC,
      Boolean(params.postOnly)
    );
    const errText = String(resp?.errorMsg || resp?.error || "").trim();
    const orderId = resp?.orderID || resp?.id || null;
    if (resp?.success === false || errText || !orderId) {
      // Reset cached CLOB client on auth/timestamp failure so next call re-derives L2 creds cleanly
      if (/401|unauth|invalid api|timestamp|expired/i.test(errText)) {
        cachedClobClient = null;
      }
      return { ok: false, error: errText || JSON.stringify(resp) };
    }
    return { ok: true, orderId };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (/401|unauth|invalid api|timestamp|expired/i.test(msg)) {
      cachedClobClient = null;
    }
    return {
      ok: false,
      error:
        err?.code === "ERR_MODULE_NOT_FOUND"
          ? "Live mode requires `pnpm add -D @polymarket/clob-client-v2 ethers@5.7.2` locally."
          : msg
    };
  }
}

interface MyOpenPosition {
  tokenId: string;
  title: string;
  outcome: string;
  shares: number;
  avgPrice: number;
  currentPrice: number;
  costUsd: number;
  valueUsd: number;
}

let cachedPositions: { ts: number; list: MyOpenPosition[] } = { ts: 0, list: [] };

async function fetchMyOpenPositions(force = false): Promise<MyOpenPosition[]> {
  const account = (CONFIG.funderAddress || CONFIG.walletAddress).trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(account)) return [];
  if (!force && Date.now() - cachedPositions.ts < 20_000) {
    return cachedPositions.list;
  }
  const resp = await fetchJson<any>(
    `https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(account)}&status=OPEN&limit=100`
  );
  const raw: any[] = Array.isArray(resp?.data) ? resp.data : Array.isArray(resp) ? resp : [];
  const list: MyOpenPosition[] = raw
    .filter((p) => String(p?.status || "OPEN").toUpperCase() === "OPEN" && Number(p?.current_size || 0) >= 5)
    .map((p) => ({
      tokenId: String(p.token_id || p.asset_id || ""),
      title: String(p.title || "Polymarket Position"),
      outcome: String(p.outcome || ""),
      shares: Math.floor(Number(p.current_size || 0) * 100) / 100,
      avgPrice: Number(p.avg_price || 0),
      currentPrice: Number(p.current_price || 0),
      costUsd: Number(p.entry_cost_usdc || p.total_cost_usdc || 0),
      valueUsd: Number(p.current_value || 0)
    }))
    .filter((p) => p.tokenId && p.shares >= 5 && p.avgPrice > 0);

  cachedPositions = { ts: Date.now(), list };
  return list;
}

let cachedLiveAccountState: {
  ts: number;
  rolling24hSpendUsd: number;
  dailyRealizedAndMtmLossUsd: number;
} = { ts: 0, rolling24hSpendUsd: 0, dailyRealizedAndMtmLossUsd: 0 };

/**
 * Compute REAL live 24h spend & realized+MTM daily loss directly from Polymarket Data API V2
 * so `maxDailySpendUsd` and `maxDailyLossUsd` circuit breakers are actually enforced in LIVE mode
 * (worker D1 metrics only track paper-mode trades).
 */
async function fetchLiveAccountState24h(force = false): Promise<{
  rolling24hSpendUsd: number;
  dailyRealizedAndMtmLossUsd: number;
}> {
  const account = (CONFIG.funderAddress || CONFIG.walletAddress).trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(account)) {
    return { rolling24hSpendUsd: 0, dailyRealizedAndMtmLossUsd: 0 };
  }
  if (!force && Date.now() - cachedLiveAccountState.ts < 30_000) {
    return {
      rolling24hSpendUsd: cachedLiveAccountState.rolling24hSpendUsd,
      dailyRealizedAndMtmLossUsd: cachedLiveAccountState.dailyRealizedAndMtmLossUsd
    };
  }

  const cutoffSec = Math.floor((Date.now() - 86_400_000) / 1000);
  const [actResp, openResp, closedResp, redeemResp] = await Promise.all([
    fetchJson<any>(`https://data-api.polymarket.com/v2/activity?user=${encodeURIComponent(account)}&limit=100`),
    fetchJson<any>(`https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(account)}&status=OPEN&limit=50`),
    fetchJson<any>(`https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(account)}&status=CLOSED&limit=50`),
    fetchJson<any>(`https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(account)}&status=REDEEMABLE&limit=50`)
  ]);

  const acts: any[] = Array.isArray(actResp?.data) ? actResp.data : [];
  let rolling24hSpendUsd = 0;
  for (const a of acts) {
    const rawTs = Number(a?.timestamp || 0);
    const tsSec = rawTs > 1e12 ? rawTs / 1000 : rawTs;
    if (
      String(a?.type || "").toUpperCase() === "TRADE" &&
      String(a?.side || "").toUpperCase() === "BUY" &&
      tsSec >= cutoffSec
    ) {
      rolling24hSpendUsd += Number(a?.usdc_size || Number(a?.price || 0) * Number(a?.size || 0) || 0);
    }
  }

  // Dedupe positions touched in the last 24h across OPEN + CLOSED + REDEEMABLE
  const posMap = new Map<string, any>();
  for (const p of [
    ...(Array.isArray(openResp?.data) ? openResp.data : []),
    ...(Array.isArray(closedResp?.data) ? closedResp.data : []),
    ...(Array.isArray(redeemResp?.data) ? redeemResp.data : [])
  ]) {
    const tokenId = String(p?.token_id || p?.asset_id || "");
    if (tokenId && !posMap.has(tokenId)) posMap.set(tokenId, p);
  }

  let net24hPnlUsd = 0;
  for (const p of posMap.values()) {
    const rawLast = Number(p?.last_event_at || p?.first_entry_at || 0);
    const lastSec = rawLast > 1e12 ? rawLast / 1000 : rawLast;
    if (lastSec >= cutoffSec) {
      net24hPnlUsd += Number(p?.total_pnl ?? (Number(p?.realized_pnl || 0) + Number(p?.unrealized_pnl || 0)));
    }
  }

  const dailyRealizedAndMtmLossUsd = Number(Math.max(0, -net24hPnlUsd).toFixed(2));
  cachedLiveAccountState = {
    ts: Date.now(),
    rolling24hSpendUsd: Number(rolling24hSpendUsd.toFixed(2)),
    dailyRealizedAndMtmLossUsd
  };
  return {
    rolling24hSpendUsd: cachedLiveAccountState.rolling24hSpendUsd,
    dailyRealizedAndMtmLossUsd: cachedLiveAccountState.dailyRealizedAndMtmLossUsd
  };
}

/**
 * Fetch fresh UN-CACHED CLOB order book directly from clob.polymarket.com (eliminating 15s KV cache lag
 * that can cause postOnly orders to cross the book), falling back to NullClear's book endpoint only on error.
 */
async function fetchLiveDirectClobBook(
  assetId: string,
  fallbackPrice: number
): Promise<{
  bestBid: number;
  bestAsk: number;
  tickSize: number;
  minOrderSize: number;
  spreadCents: number;
  source: "direct_clob" | "nullclear_cache" | "fallback";
}> {
  const direct = await fetchJson<any>(
    `https://clob.polymarket.com/book?token_id=${encodeURIComponent(assetId)}`,
    undefined,
    4500
  );
  if (direct && (Array.isArray(direct.bids) || Array.isArray(direct.asks))) {
    const tickSize = Number(direct.tick_size || direct.minimum_tick_size || 0.01) || 0.01;
    const minOrderSize = Math.max(5, Number(direct.min_order_size || 5) || 5);
    const validBids = (Array.isArray(direct.bids) ? direct.bids : [])
      .map((b: any) => Number(b?.price))
      .filter((p: number) => Number.isFinite(p) && p > 0 && p < 1);
    const validAsks = (Array.isArray(direct.asks) ? direct.asks : [])
      .map((a: any) => Number(a?.price))
      .filter((p: number) => Number.isFinite(p) && p > 0 && p < 1);
    if (validBids.length > 0 && validAsks.length > 0) {
      const bestBid = floorToTickSize(Math.max(...validBids), tickSize);
      const bestAsk = floorToTickSize(Math.min(...validAsks), tickSize);
      return {
        bestBid,
        bestAsk,
        tickSize,
        minOrderSize,
        spreadCents: Number(Math.max(0, (bestAsk - bestBid) * 100).toFixed(2)),
        source: "direct_clob"
      };
    }
  }

  const cached = await fetchJson<{
    success: boolean;
    book: { bestAsk: number; bestBid: number; tickSize: number };
  }>(`${CONFIG.nullclearBaseUrl}/api/poly/book/${encodeURIComponent(assetId)}?fallbackPrice=${fallbackPrice}`);
  if (cached?.book) {
    const tickSize = cached.book.tickSize ?? 0.01;
    const bestBid = cached.book.bestBid ?? Math.max(0.01, fallbackPrice - tickSize);
    const bestAsk = cached.book.bestAsk ?? Math.min(0.99, fallbackPrice + tickSize);
    return {
      bestBid,
      bestAsk,
      tickSize,
      minOrderSize: 5,
      spreadCents: Number(Math.max(0, (bestAsk - bestBid) * 100).toFixed(2)),
      source: "nullclear_cache"
    };
  }
  return {
    bestBid: Math.max(0.01, fallbackPrice - 0.01),
    bestAsk: fallbackPrice,
    tickSize: 0.01,
    minOrderSize: 5,
    spreadCents: 1,
    source: "fallback"
  };
}

/**
 * Extract canonical underlying asset/subject from market title or event_slug so we can detect
 * cross-event multi-strike options ladders (e.g. Tokor holding 26 ETH strikes across 7 expiries)
 * WITHOUT banning hybrid traders' clean standalone trades in unrelated categories!
 */
function extractUnderlyingAsset(title: string, eventSlug?: string): string | null {
  const text = `${title || ""} ${eventSlug || ""}`.toLowerCase();
  const patterns: Array<[string, RegExp]> = [
    ["BTC", /\b(?:bitcoin|btc)\b/i],
    ["ETH", /\b(?:ethereum|eth)\b/i],
    ["SOL", /\b(?:solana|sol)\b/i],
    ["XRP", /\b(?:xrp|ripple)\b/i],
    ["DOGE", /\b(?:dogecoin|doge)\b/i],
    ["HYPE", /\b(?:hyperliquid|hype)\b/i],
    ["BNB", /\bbnb\b/i],
    ["SUI", /\bsui\b/i],
    ["ADA", /\b(?:cardano|ada)\b/i],
    ["AVAX", /\b(?:avalanche|avax)\b/i],
    ["GOLD", /\b(?:gold|xauusd|xau)\b|\(gc\)/i],
    ["SILVER", /\b(?:silver|xagusd|xag)\b/i],
    ["OIL", /\b(?:crude oil|wti|brent)\b/i],
    ["SPX", /\b(?:s&p\s*500|spx|spy)\b/i],
    ["NDX", /\b(?:nasdaq|qqq|ndx)\b/i],
    ["FED", /\b(?:federal reserve|fomc|fed\b.*(?:rate|bps|cut|hike|increase|decrease))/i],
    ["CPI", /\b(?:cpi|inflation rate)\b/i],
    ["NVIDIA", /\b(?:nvidia|nvda)\b/i],
    ["APPLE", /\b(?:apple|aapl)\b/i],
    ["MICROSOFT", /\b(?:microsoft|msft)\b/i],
    ["TESLA", /\b(?:tesla|tsla)\b/i],
    ["ANTHROPIC", /\banthropic\b/i],
    ["OPENAI", /\bopenai\b/i],
    ["GOOGLE", /\b(?:google|alphabet|googl)\b/i],
    ["AMAZON", /\b(?:amazon|amzn)\b/i],
    ["SPACEX", /\bspacex\b/i]
  ];
  for (const [asset, re] of patterns) {
    if (re.test(text)) return asset;
  }
  return null;
}

const whaleOpenBookCache = new Map<string, { ts: number; rows: any[] }>();

async function fetchWhaleOpenBook(whaleAddress: string): Promise<any[] | null> {
  const key = whaleAddress.toLowerCase();
  const cached = whaleOpenBookCache.get(key);
  if (cached && Date.now() - cached.ts < 45_000) return cached.rows;
  const resp = await fetchJson<any>(
    `https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(key)}&status=OPEN&limit=100`
  );
  if (!resp || !Array.isArray(resp.data)) return null;
  whaleOpenBookCache.set(key, { ts: Date.now(), rows: resp.data });
  return resp.data;
}

/**
 * ALPHA ENGINE v6.2 — LIVE PRE-ENTRY WHALE POSITION, CROSS-EVENT ASSET LADDER & OPEN-BOOK VERIFICATION:
 * Before we EVER enter a BUY, query the whale's ACTUAL live OPEN on-chain position:
 * 1. Distinguishes transient API failure (`apiError: true`) from a real 0-share exit.
 * 2. Confirms the whale STILL holds >= 75% of the shares they just bought (impossible to enter after
 *    a smart-contract CONVERSION, MERGE, or instant flip!).
 * 3. Confirms >= 85% of the whale's live open dollar value on that `event_id` is directional on THIS
 *    exact `assetId` (blocks hedged multi-leg bets, opposite-side legs, and NegRisk baskets!).
 * 4. Cross-Event Underlying-Asset Ladder Guard: checks ALL open positions across all events on the
 *    same underlying asset (e.g. ETH/BTC/Anthropic). Blocks multi-strike ladders (>= 4 open legs on
 *    that asset) or minor cross-event hedges (< 25% of whale's total open exposure on that asset).
 * 5. Open-Book Portfolio Conviction Floor: ensures the position is meaningful relative to the whale's
 *    actual open portfolio (blocks $300 scratch-offs on a $290K book while allowing $2.6K+ standalone bets).
 */
async function verifyWhaleStillHoldingDirectional(params: {
  whaleAddress: string;
  assetId: string;
  conditionId?: string;
  marketTitle?: string;
  eventSlug?: string;
  tradeShares: number;
  minLiveValueUsd?: number;
  elite?: boolean;
  isConsensus?: boolean;
}): Promise<{
  ok: boolean;
  apiError?: boolean;
  reason?: string;
  liveWhaleShares: number;
  liveWhaleValueUsd: number;
  directionalSharePct: number;
}> {
  const addr = encodeURIComponent(params.whaleAddress.toLowerCase());
  const url = params.conditionId
    ? `https://data-api.polymarket.com/v2/positions?user=${addr}&condition=${encodeURIComponent(params.conditionId)}&status=OPEN&limit=20`
    : `https://data-api.polymarket.com/v2/positions?user=${addr}&status=OPEN&limit=100`;

  const posResp = await fetchJson<any>(url);
  if (!posResp || !Array.isArray(posResp.data)) {
    return {
      ok: false,
      apiError: true,
      reason: "DATA_API_TRANSIENT_ERROR",
      liveWhaleShares: 0,
      liveWhaleValueUsd: 0,
      directionalSharePct: 0
    };
  }
  const rows: any[] = posResp.data;
  const targetPos = rows.find(
    (p) => String(p?.token_id || p?.asset_id || "") === params.assetId && String(p?.status || "OPEN").toUpperCase() === "OPEN"
  );

  if (!targetPos) {
    return {
      ok: false,
      reason: "WHALE_ALREADY_EXITED_OR_CONVERTED (live OPEN position = 0 shares)",
      liveWhaleShares: 0,
      liveWhaleValueUsd: 0,
      directionalSharePct: 0
    };
  }

  const liveShares = Number(targetPos.current_size || 0);
  const liveValue = Number(targetPos.current_value || liveShares * Number(targetPos.current_price || targetPos.avg_price || 0));

  const minLiveUsd = params.minLiveValueUsd ?? CONFIG.minWhaleNotionalUsd;
  if (liveShares < params.tradeShares * 0.75 || liveValue < minLiveUsd) {
    return {
      ok: false,
      reason: `WHALE_TRIMMED_OR_CONVERTED (holding ${liveShares.toFixed(1)} / ${params.tradeShares.toFixed(1)} shares, $${liveValue.toFixed(0)})`,
      liveWhaleShares: liveShares,
      liveWhaleValueUsd: liveValue,
      directionalSharePct: 0
    };
  }

  // Also check opposite side in the exact same condition
  const oppPos = rows.find(
    (p) => String(p?.token_id || p?.asset_id || "") !== params.assetId && Number(p?.current_size || 0) > 1
  );
  if (oppPos) {
    const oppVal = Number(oppPos.current_value || Number(oppPos.current_size || 0) * Number(oppPos.current_price || 0.5));
    if (oppVal >= liveValue * 0.15) {
      return {
        ok: false,
        reason: `WHALE_HOLDS_OPPOSITE_OUTCOME (opp=$${oppVal.toFixed(0)} vs target=$${liveValue.toFixed(0)})`,
        liveWhaleShares: liveShares,
        liveWhaleValueUsd: liveValue,
        directionalSharePct: Number(((liveValue / (liveValue + oppVal)) * 100).toFixed(1))
      };
    }
  }

  // Event-level live hedge verification: check ALL open legs in the same event_id
  let directionalSharePct = 100;
  const eventId = String(targetPos.event_id || "").trim();
  if (eventId) {
    const evResp = await fetchJson<any>(
      `https://data-api.polymarket.com/v2/positions?user=${addr}&event_id=${encodeURIComponent(eventId)}&status=OPEN&limit=50`
    );
    const evRows: any[] = Array.isArray(evResp?.data) ? evResp.data : [];
    const totalEventVal = evRows.reduce(
      (sum, p) => sum + Math.max(0, Number(p?.current_value || Number(p?.current_size || 0) * Number(p?.current_price || 0))),
      0
    );
    if (totalEventVal > 0) {
      directionalSharePct = Number(((liveValue / totalEventVal) * 100).toFixed(1));
      if (directionalSharePct < 85) {
        return {
          ok: false,
          reason: `WHALE_EVENT_HEDGED (${directionalSharePct}% directional across ${evRows.length} open legs in event ${eventId})`,
          liveWhaleShares: liveShares,
          liveWhaleValueUsd: liveValue,
          directionalSharePct
        };
      }
    }
  }

  // Filter 1 & Filter 3: Cross-Event Underlying-Asset Ladder Guard + Open-Book Portfolio Conviction Floor
  // Uses 45s cached full open book (never blocks on transient null; only fires when open book is available)
  const openBook = await fetchWhaleOpenBook(params.whaleAddress);
  if (openBook && openBook.length >= 2) {
    const targetAsset = extractUnderlyingAsset(
      params.marketTitle || String(targetPos.title || ""),
      params.eventSlug || String(targetPos.event_slug || "")
    );
    if (targetAsset) {
      const sameAssetMap = new Map<string, number>();
      for (const p of openBook) {
        if (String(p?.status || "OPEN").toUpperCase() !== "OPEN") continue;
        const tok = String(p?.token_id || p?.asset_id || "");
        const val = Math.max(0, Number(p?.current_value || Number(p?.current_size || 0) * Number(p?.current_price || 0)));
        if (!tok || val < 25) continue;
        const pAsset = extractUnderlyingAsset(String(p?.title || ""), String(p?.event_slug || ""));
        if (pAsset === targetAsset) {
          sameAssetMap.set(tok, val);
        }
      }
      // Ensure current target position is represented in sameAssetMap
      sameAssetMap.set(params.assetId, Math.max(liveValue, sameAssetMap.get(params.assetId) || 0));
      const sameAssetLegs = sameAssetMap.size;
      const totalAssetVal = Array.from(sameAssetMap.values()).reduce((s, v) => s + v, 0);
      const assetSharePct = totalAssetVal > 0 ? Number(((liveValue / totalAssetVal) * 100).toFixed(1)) : 100;

      // Rule 1A: Multi-strike options/ladder book (>= 4 open legs on same underlying asset across events)
      if (sameAssetLegs >= 4) {
        return {
          ok: false,
          reason: `WHALE_ASSET_LADDER (${sameAssetLegs} open ${targetAsset} legs across events, $${totalAssetVal.toFixed(0)} total; target is ${assetSharePct}%)`,
          liveWhaleShares: liveShares,
          liveWhaleValueUsd: liveValue,
          directionalSharePct: assetSharePct
        };
      }
      // Rule 1B: Minor cross-event hedge/satellite leg (< 25% of whale's total exposure on same underlying)
      if (sameAssetLegs >= 2 && assetSharePct < 25) {
        return {
          ok: false,
          reason: `WHALE_ASSET_MINOR_LEG (${assetSharePct}% of whale's $${totalAssetVal.toFixed(0)} open ${targetAsset} exposure across ${sameAssetLegs} legs)`,
          liveWhaleShares: liveShares,
          liveWhaleValueUsd: liveValue,
          directionalSharePct: assetSharePct
        };
      }
    }

    // Filter 3: Open-Book Portfolio-Relative Conviction Floor (waived on 2x Consensus)
    if (!params.isConsensus) {
      const significantOpenVals = openBook
        .filter((p) => String(p?.status || "OPEN").toUpperCase() === "OPEN")
        .map((p) => Math.max(0, Number(p?.current_value || Number(p?.current_size || 0) * Number(p?.current_price || 0))))
        .filter((v) => v >= 100)
        .sort((a, b) => b - a);

      if (significantOpenVals.length >= 5) {
        const totalOpenBookUsd = significantOpenVals.reduce((s, v) => s + v, 0);
        const top20 = significantOpenVals.slice(0, 20);
        const openBookMedianUsd = top20[Math.floor(top20.length / 2)];
        const bookFloorUsd = params.elite
          ? Math.min(800, openBookMedianUsd * 0.15)
          : Math.min(1500, Math.max(openBookMedianUsd * 0.35, totalOpenBookUsd * 0.005));

        if (liveValue < bookFloorUsd) {
          return {
            ok: false,
            reason: `WHALE_DUST_VS_BOOK ($${liveValue.toFixed(0)} < $${bookFloorUsd.toFixed(0)} open-book conviction floor on $${totalOpenBookUsd.toFixed(0)} portfolio)`,
            liveWhaleShares: liveShares,
            liveWhaleValueUsd: liveValue,
            directionalSharePct
          };
        }
      }
    }
  }

  return {
    ok: true,
    liveWhaleShares: liveShares,
    liveWhaleValueUsd: liveValue,
    directionalSharePct
  };
}

/**
 * Cancel stale unfilled 0%-fee postOnly Maker BUY orders after CONFIG.makerEntryTtlMs (default 5 min)
 * so passive entries never suffer delayed adverse selection hours later.
 */
async function cancelStaleMakerEntries(state: RunnerState): Promise<void> {
  if (CONFIG.mode !== "live") return;
  const pending = state.pendingMakerEntries || [];
  if (pending.length === 0) return;

  const now = Date.now();
  const expired = pending.filter((p) => now - p.createdAt >= (p.ttlMs || CONFIG.makerEntryTtlMs));
  if (expired.length === 0) return;

  try {
    const { client } = await getClobClient();
    const openOrdersRaw = await client.getOpenOrders();
    const openOrders: any[] = Array.isArray(openOrdersRaw?.data)
      ? openOrdersRaw.data
      : Array.isArray(openOrdersRaw)
        ? openOrdersRaw
        : [];
    const openById = new Map<string, any>(
      openOrders.map((o) => [String(o?.id || o?.orderID || ""), o])
    );

    const remaining: PendingMakerEntry[] = [];
    for (const p of pending) {
      const effectiveTtl = p.ttlMs || CONFIG.makerEntryTtlMs;
      if (now - p.createdAt < effectiveTtl) {
        remaining.push(p);
        continue;
      }
      const openOrder = openById.get(p.orderId);
      if (openOrder) {
        try {
          await client.cancelOrder({ orderID: p.orderId });
          const matchedShares = Number(openOrder?.size_matched || 0);
          // If 0 shares filled, release assetId lock & clean up positionOrigin so future consensus can still enter
          if (matchedShares < 1) {
            state.enteredAssetIds = (state.enteredAssetIds || []).filter((id) => id !== p.assetId);
            if (state.positionOrigins) delete state.positionOrigins[p.assetId];
          }
          console.log(
            `[MAKER TTL CANCELLED] ${p.marketTitle.slice(0, 48)} | unfilled after ${Math.round(effectiveTtl / 1000)}s ` +
              `(matched=${matchedShares}) | orderId=${p.orderId.slice(0, 12)}`
          );
        } catch (err: any) {
          console.error(`[MAKER CANCEL WARN] ${p.orderId.slice(0, 12)}:`, err?.message || err);
          remaining.push(p); // Retry cancel next cycle if cancel failed
        }
      }
    }
    state.pendingMakerEntries = remaining;
    saveState(state);
  } catch {}
}

let lastWhaleExitCheckAt = 0;
const whaleExitStrikeCounts = new Map<string, number>();

/**
 * Continuous Whale-Position Exit Monitor (every 60s):
 * Catches smart-contract CONVERSION / MERGE / partial exits that never show up as a single CLOB SELL!
 * Hardened against false exits:
 * - Requires `origin.conditionId` (never paginates a 500-pos whale blindly)
 * - Ignores `null` / malformed Data API responses (never panic-sells on transient 429/502)
 * - Requires 2 consecutive 60s confirmations (`strikes >= 2`) before mirroring an emergency exit
 * - Cancels any resting TP SELL order on the asset first so shares aren't locked!
 */
async function monitorWhalePositionExits(state: RunnerState): Promise<void> {
  if (CONFIG.mode !== "live" || !CONFIG.mirrorWhaleSells) return;
  if (Date.now() - lastWhaleExitCheckAt < 60_000) return;
  lastWhaleExitCheckAt = Date.now();

  const origins = state.positionOrigins || {};
  const myPositions = await fetchMyOpenPositions();
  if (myPositions.length === 0) return;

  const exitedSet = new Set(state.exitedAssetIds || []);

  for (const pos of myPositions) {
    if (exitedSet.has(pos.tokenId) || pos.shares < 5) continue;
    const origin = origins[pos.tokenId];
    // Require exact conditionId so we never hit limit=100 truncation on large whales
    if (!origin || !origin.whaleAddress || !origin.conditionId || origin.whaleInitialShares <= 0) continue;
    // Give newly entered trades 2 minutes to settle on Data API before monitoring exits
    if (Date.now() - origin.enteredAt < 120_000) continue;

    const url = `https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(origin.whaleAddress)}&condition=${encodeURIComponent(origin.conditionId)}&status=OPEN&limit=10`;
    const resp = await fetchJson<any>(url);
    // CRITICAL: Never treat a transient API error / 429 / timeout as 0 whale shares!
    if (!resp || !Array.isArray(resp.data)) continue;

    const whalePos = resp.data.find((p: any) => String(p?.token_id || p?.asset_id || "") === pos.tokenId);
    const whaleRemainingShares = Number(whalePos?.current_size || 0);

    if (whaleRemainingShares >= origin.whaleInitialShares * 0.3) {
      whaleExitStrikeCounts.delete(pos.tokenId);
      continue;
    }

    // Require 2 consecutive confirmations before mirroring emergency exit
    const strikes = (whaleExitStrikeCounts.get(pos.tokenId) || 0) + 1;
    whaleExitStrikeCounts.set(pos.tokenId, strikes);
    if (strikes < 2) {
      console.log(
        `[WHALE EXIT CONFIRM 1/2] ${origin.whaleName} dropped ${origin.whaleInitialShares.toFixed(1)} -> ${whaleRemainingShares.toFixed(1)} sh on ${pos.title.slice(0, 40)} — confirming next cycle`
      );
      continue;
    }

    // Cancel any existing resting SELL/TP order on this tokenId so shares are unlocked
    try {
      const { client } = await getClobClient();
      const openRaw = await client.getOpenOrders();
      const openList: any[] = Array.isArray(openRaw?.data) ? openRaw.data : Array.isArray(openRaw) ? openRaw : [];
      for (const o of openList) {
        if (String(o?.asset_id || "") === pos.tokenId && String(o?.side || "").toUpperCase() === "SELL") {
          await client.cancelOrder({ orderID: String(o.id || o.orderID) }).catch(() => {});
        }
      }
    } catch {}

    const liveBook = await fetchLiveDirectClobBook(pos.tokenId, pos.currentPrice);
    const tickSize = liveBook.tickSize;
    const bestBid = floorToTickSize(liveBook.bestBid, tickSize);

    const exitExec = await submitLocalClobOrder({
      tokenId: pos.tokenId,
      side: "SELL",
      price: bestBid,
      sizeUsd: pos.shares * bestBid,
      tickSize,
      exactShares: pos.shares,
      minOrderSize: liveBook.minOrderSize,
      postOnly: false
    });

    if (exitExec.ok) {
      whaleExitStrikeCounts.delete(pos.tokenId);
      state.exitedAssetIds = [...(state.exitedAssetIds || []), pos.tokenId];
      const exitEntry: RunnerJournalEntry = {
        ts: Date.now(),
        mode: "live",
        whaleName: `${origin.whaleName} (ONCHAIN_EXIT)`,
        whaleAddress: origin.whaleAddress,
        marketTitle: `${pos.title} (${pos.outcome})`,
        category: "whale_onchain_exit",
        side: "SELL",
        whalePrice: pos.avgPrice,
        liveAsk: bestBid,
        sizeUsd: Number((pos.shares * bestBid).toFixed(2)),
        verdict: "ALLOWED",
        rejectionCode: null,
        feeUsd: 0,
        slippageCents: 0,
        combinedDragPct: 0,
        receiptUrl: `${CONFIG.nullclearBaseUrl}/whale/${origin.whaleAddress}`,
        clobOrderId: exitExec.orderId || null
      };
      state.entries.push(exitEntry);
      appendJournalMarkdown(exitEntry);
      saveState(state);
      console.log(
        `[WHALE ON-CHAIN EXIT MIRROR] ${origin.whaleName} dropped ${origin.whaleInitialShares.toFixed(1)} -> ${whaleRemainingShares.toFixed(1)} sh | ` +
          `exited ${pos.title.slice(0, 44)} @ ${(bestBid * 100).toFixed(1)}c | orderId=${exitExec.orderId}`
      );
    }
  }
}

/**
 * Automatic 0%-fee postOnly Maker Take-Profit watcher:
 * Rests a 0%-fee limit sell when a held position hits +POLY_TAKE_PROFIT_PCT (default +50%)
 * OR reaches >= POLY_TAKE_PROFIT_HIGH_PROB (default 90c) from an entry <= 80c.
 */
async function checkTakeProfitLimits(state: RunnerState): Promise<void> {
  if (CONFIG.mode !== "live" || CONFIG.takeProfitPct <= 0) return;
  const positions = await fetchMyOpenPositions();
  if (positions.length === 0) return;

  const tpSet = new Set(state.tpOrderAssetIds || []);
  const exitSet = new Set(state.exitedAssetIds || []);

  // Also check live open orders once per cycle so we never duplicate a resting sell order
  let openSellAssets = new Set<string>();
  try {
    const { client } = await getClobClient();
    const openOrders = await client.getOpenOrders();
    const list: any[] = Array.isArray(openOrders?.data)
      ? openOrders.data
      : Array.isArray(openOrders)
        ? openOrders
        : [];
    for (const o of list) {
      if (String(o?.side || "").toUpperCase() === "SELL" && o?.asset_id) {
        openSellAssets.add(String(o.asset_id));
      }
    }
  } catch {}

  for (const pos of positions) {
    if (tpSet.has(pos.tokenId) || exitSet.has(pos.tokenId) || openSellAssets.has(pos.tokenId)) {
      continue;
    }
    const gainPct = ((pos.currentPrice - pos.avgPrice) / pos.avgPrice) * 100;
    const hitPctTarget = gainPct >= CONFIG.takeProfitPct && pos.avgPrice <= 0.65;
    // Stop clipping 70c-85c directional winners at 88c — let them ride to 95c / $1.00 free redemption!
    const hitNearResolutionRecycle = pos.currentPrice >= 0.95 && pos.avgPrice <= 0.85;
    const hitHighProbTarget = pos.currentPrice >= CONFIG.takeProfitHighProb && pos.avgPrice <= 0.65;
    if (!hitPctTarget && !hitHighProbTarget && !hitNearResolutionRecycle) continue;

    // Use direct UN-CACHED CLOB book so postOnly TP SELL never crosses a ticked-up bid
    const liveBook = await fetchLiveDirectClobBook(pos.tokenId, pos.currentPrice);
    const tickSize = liveBook.tickSize;
    const bestBid = liveBook.bestBid;
    const bestAsk = liveBook.bestAsk;

    // Confirm real bid liquidity (ignore fake midpoints caused by an empty 99c ask)
    const bidGainPct = ((bestBid - pos.avgPrice) / pos.avgPrice) * 100;
    const realBidReady =
      (bestBid >= 0.95 && bidGainPct >= 10) ||
      (bidGainPct >= 35 &&
        pos.avgPrice <= 0.65 &&
        (bidGainPct >= CONFIG.takeProfitPct - 5 || bestBid >= CONFIG.takeProfitHighProb - 0.03));
    if (!realBidReady) continue;

    // Rest strictly at top-of-book maker touch (bestBid + 1 tick) so postOnly guarantees 0% fee AND fills fast
    const rawMakerPrice = Math.min(0.98, Math.min(bestAsk, bestBid + tickSize));
    const makerPrice = floorToTickSize(Math.max(bestBid + tickSize, rawMakerPrice), tickSize);

    const tpExec = await submitLocalClobOrder({
      tokenId: pos.tokenId,
      side: "SELL",
      price: makerPrice,
      sizeUsd: pos.shares * makerPrice,
      tickSize,
      exactShares: pos.shares,
      minOrderSize: liveBook.minOrderSize,
      postOnly: true
    });

    if (tpExec.ok) {
      state.tpOrderAssetIds = [...(state.tpOrderAssetIds || []), pos.tokenId];
      const entry: RunnerJournalEntry = {
        ts: Date.now(),
        mode: "live",
        whaleName: "AUTO_TP_0%_FEE",
        whaleAddress: CONFIG.funderAddress || CONFIG.walletAddress,
        marketTitle: `${pos.title} (${pos.outcome})`,
        category: "take_profit",
        side: "SELL",
        whalePrice: pos.avgPrice,
        liveAsk: makerPrice,
        sizeUsd: Number((pos.shares * makerPrice).toFixed(2)),
        verdict: "ALLOWED",
        rejectionCode: null,
        feeUsd: 0,
        slippageCents: 0,
        combinedDragPct: 0,
        receiptUrl: `${CONFIG.nullclearBaseUrl}/terminal`,
        clobOrderId: tpExec.orderId || null
      };
      state.entries.push(entry);
      appendJournalMarkdown(entry);
      saveState(state);
      console.log(
        `[LIVE TP RESTED 0%-FEE] ${pos.title} (${pos.outcome}) | entry=${(pos.avgPrice * 100).toFixed(1)}c -> ` +
          `limitSell=${(makerPrice * 100).toFixed(1)}c (+${gainPct.toFixed(1)}%) | shares=${pos.shares} | orderId=${tpExec.orderId}`
      );
    } else {
      console.error(`[TP LIMIT ERROR] ${pos.title}: ${tpExec.error}`);
    }
  }
}

const lastArbSkipLogAt = new Map<string, number>();
let pollCycleCount = 0;

async function pollOnce(whales: WatchedWhaleTarget[], state: RunnerState, warmStart: boolean): Promise<void> {
  const seen = new Set(state.seenTradeIds);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!warmStart) pollCycleCount += 1;

  for (let wi = 0; wi < whales.length; wi++) {
    const whale = whales[wi];
    const elite = isEliteWhale(whale);
    // Tier-1 Elite (>= 90) polled EVERY cycle (10s); Tier-2 (72-89) polled every 2nd cycle (20s)
    // Cuts Polymarket Data API 429 pressure by ~35% while giving Tier-1 whales 2x faster reaction speed.
    if (!warmStart && !elite && pollCycleCount % 2 === 0) continue;

    // Gentle inter-whale stagger in production to prevent Data API V2 HTTP 429 bursts
    if (wi > 0 && process.env.POLY_RUNNER_DISABLE_AUTO_MAIN !== "true") {
      await new Promise((r) => setTimeout(r, 120));
    }

    // Poll `/v2/activity` (limit=60 for Tier-1 Elite so 25+ REDEEM bursts like 0x62d5 never hide fresh TRADEs!)
    const activityLimit = elite ? 60 : 40;
    const resp = await fetchJson<any>(
      `https://data-api.polymarket.com/v2/activity?user=${encodeURIComponent(whale.address)}&limit=${activityLimit}`
    );
    const list: any[] = Array.isArray(resp?.data) ? resp.data : Array.isArray(resp) ? resp : [];

    // Filter 2: Asset-Scoped CONVERSION/MERGE Detector + per-token BUY aggregation
    // Blocks ONLY the arbed asset/event for hybrid traders (e.g. Tokor merging BTC/ETH strikes while still
    // making clean Oil/Apple/Election trades!), and only wallet-blocks pure NegRisk bots (CONVERSION >= 3 or arbRatio >= 30%).
    let conversionCount = 0;
    let mergeCount = 0;
    const arbAssets = new Set<string>();
    const arbEvents = new Set<string>();
    const buyTotalByToken = new Map<string, number>();
    const buyEventsByToken = new Map<string, Array<{ tsSec: number; usd: number }>>();
    for (const r of list) {
      const t = String(r?.type || "").toUpperCase();
      if (t === "CONVERSION" || t === "MERGE" || t === "SPLIT") {
        if (t === "CONVERSION") conversionCount += 1;
        else if (t === "MERGE") mergeCount += 1;
        const rSlug = String(r?.event_slug ?? r?.event_id ?? "").trim().toLowerCase();
        const rAsset = extractUnderlyingAsset(String(r?.title || ""), rSlug);
        if (rSlug) arbEvents.add(rSlug);
        if (rAsset) arbAssets.add(rAsset);
      } else if (t === "TRADE" && String(r?.side || "").toUpperCase() === "BUY") {
        const tok = String(r?.position_id ?? r?.asset_id ?? r?.asset ?? r?.token_id ?? "");
        const n = Number(r?.usdc_size || Number(r?.price || 0) * Number(r?.size || 0) || 0);
        const rawT = Number(r?.timestamp || 0);
        const tsS = rawT > 1e12 ? Math.floor(rawT / 1000) : rawT;
        if (tok && Number.isFinite(n) && n > 0) {
          buyTotalByToken.set(tok, (buyTotalByToken.get(tok) || 0) + n);
          const arr = buyEventsByToken.get(tok) || [];
          arr.push({ tsSec: tsS, usd: n });
          buyEventsByToken.set(tok, arr);
        }
      }
    }
    const arbRatio = list.length > 0 ? (conversionCount + mergeCount) / list.length : 0;
    const isWalletWideArbBot = !warmStart && (conversionCount >= 3 || arbRatio >= 0.30);
    if (isWalletWideArbBot) {
      const lastLog = lastArbSkipLogAt.get(whale.address) || 0;
      if (Date.now() - lastLog > 3_600_000) {
        lastArbSkipLogAt.set(whale.address, Date.now());
        console.log(
          `[SKIPPED ARB WHALE] ${whale.displayName} | ${conversionCount} CONVERSION + ${mergeCount} MERGE in last ${list.length} events (${(arbRatio * 100).toFixed(0)}%)`
        );
      }
    }

    // Tiered Conviction Floor computed on PER-MARKET total BUY size (not tiny individual partial fills):
    // - Tier 1 Elite (>= 90): 25% of median market size (min $100, capped at $1,000 floor)
    // - Tier 2 Secondary (72-89): 60% of median market size (min $150, capped at $2,500 floor)
    const perMarketTotals = Array.from(buyTotalByToken.values())
      .filter((v) => v >= 25)
      .sort((a, b) => a - b);
    const medianWhaleNotional =
      perMarketTotals.length >= 4
        ? perMarketTotals[Math.floor(perMarketTotals.length / 2)]
        : 0;
    const baseMinNotional = elite ? CONFIG.eliteMinWhaleNotionalUsd : CONFIG.minWhaleNotionalUsd;
    const minConvictionUsd = elite
      ? Math.max(baseMinNotional, Math.min(1000, medianWhaleNotional * 0.25))
      : Math.max(baseMinNotional, Math.min(2500, medianWhaleNotional * 0.60));

    for (const row of list) {
      if (String(row?.type || "TRADE").toUpperCase() !== "TRADE") continue;

      const assetId = String(row.position_id ?? row.asset_id ?? row.asset ?? row.token_id ?? "");
      const side = String(row.side || "BUY").toUpperCase() === "SELL" ? "SELL" : "BUY";
      const txHash = String(row.transaction_hash ?? row.id ?? `${whale.address}_${row.timestamp}`);
      const tradeId = `${txHash}_${assetId}_${side}`;
      if (seen.has(tradeId) || seen.has(txHash)) continue;
      const rawTs = Number(row.timestamp || 0);
      const rowTsSec = rawTs > 1e12 ? Math.floor(rawTs / 1000) : rawTs;

      // Warm start marks historical fills as seen so we ONLY copy brand-new trades going forward
      if (warmStart) {
        seen.add(tradeId);
        state.seenTradeIds.push(tradeId);
        continue;
      }

      // 15-second settlement confirmation window for BUYs:
      // Defeats <15s smart-contract flash-conversions (e.g. kaxel78 converts in 11s) AND avoids
      // Data API /v2/positions indexing lag on brand-new genuine whale fills!
      if (side === "BUY" && rowTsSec > 0 && nowSec - rowTsSec < 15) {
        continue;
      }

      seen.add(tradeId);
      state.seenTradeIds.push(tradeId);

      // Freshness guard: never copy stale fills older than 20 min (prevents replay on restarts/pagination shifts)
      if (rowTsSec > 0 && nowSec - rowTsSec > 1200) continue;

      if (!assetId) continue;

      const marketTitle = String(row.title ?? row.market_title ?? row.question ?? "Polymarket Contract");

      // Feature 1: Auto-mirror whale SELL exits if we currently hold >= 5 shares of this outcome token
      if (side === "SELL") {
        if (!CONFIG.mirrorWhaleSells || CONFIG.mode !== "live") continue;
        const exitedSet = new Set(state.exitedAssetIds || []);
        if (exitedSet.has(assetId)) continue;
        const myPositions = await fetchMyOpenPositions();
        const held = myPositions.find((p) => p.tokenId === assetId);
        if (!held || held.shares < 5) continue;

        // Cancel any existing resting TP SELL order on this assetId first so shares aren't locked on CLOB!
        try {
          const { client } = await getClobClient();
          const openRaw = await client.getOpenOrders();
          const openList: any[] = Array.isArray(openRaw?.data) ? openRaw.data : Array.isArray(openRaw) ? openRaw : [];
          for (const o of openList) {
            if (String(o?.asset_id || "") === assetId && String(o?.side || "").toUpperCase() === "SELL") {
              await client.cancelOrder({ orderID: String(o.id || o.orderID) }).catch(() => {});
            }
          }
        } catch {}

        const liveExitBook = await fetchLiveDirectClobBook(assetId, held.currentPrice);
        const exitTick = liveExitBook.tickSize;
        const exitBid = floorToTickSize(liveExitBook.bestBid, exitTick);

        const exitExec = await submitLocalClobOrder({
          tokenId: assetId,
          side: "SELL",
          price: exitBid,
          sizeUsd: held.shares * exitBid,
          tickSize: exitTick,
          exactShares: held.shares,
          minOrderSize: liveExitBook.minOrderSize,
          postOnly: false
        });
        if (exitExec.ok) {
          state.exitedAssetIds = [...(state.exitedAssetIds || []), assetId];
          const exitEntry: RunnerJournalEntry = {
            ts: Date.now(),
            mode: "live",
            whaleName: `${whale.displayName} (EXIT)`,
            whaleAddress: whale.address,
            marketTitle,
            category: "whale_exit",
            side: "SELL",
            whalePrice: Number(row.price ?? exitBid),
            liveAsk: exitBid,
            sizeUsd: Number((held.shares * exitBid).toFixed(2)),
            verdict: "ALLOWED",
            rejectionCode: null,
            feeUsd: 0,
            slippageCents: 0,
            combinedDragPct: 0,
            receiptUrl: `${CONFIG.nullclearBaseUrl}/whale/${whale.address}`,
            clobOrderId: exitExec.orderId || null
          };
          state.entries.push(exitEntry);
          appendJournalMarkdown(exitEntry);
          console.log(
            `[LIVE WHALE EXIT] ${whale.displayName} sold ${marketTitle.slice(0, 48)} | ` +
              `exited ${held.shares} shares @ ${(exitBid * 100).toFixed(1)}c | orderId=${exitExec.orderId}`
          );
        } else {
          console.error(`[LIVE WHALE EXIT ERROR] ${marketTitle}: ${exitExec.error}`);
        }
        continue;
      }

      if (isWalletWideArbBot) continue;

      const eventKey = String(row.event_slug ?? row.event_id ?? "").trim().toLowerCase();
      const rowUnderlyingAsset = extractUnderlyingAsset(marketTitle, eventKey);
      if ((rowUnderlyingAsset && arbAssets.has(rowUnderlyingAsset)) || (eventKey && arbEvents.has(eventKey))) {
        whaleArbBlockStreak.set(whale.address, (whaleArbBlockStreak.get(whale.address) || 0) + 1);
        console.log(
          `[SKIPPED ASSET ARB] ${whale.displayName} | ${marketTitle.slice(0, 48)} | recent CONVERSION/MERGE in ${rowUnderlyingAsset || eventKey}`
        );
        continue;
      }

      const price = Number(row.price ?? row.avg_price ?? 0);
      const shares = Number(row.size ?? row.shares ?? 0);
      const whaleNotionalUsd = Number(row.usdc_size || price * shares);
      const minBandPrice = elite ? CONFIG.eliteMinEntryPrice : CONFIG.tier2MinEntryPrice;
      const maxBandPrice = elite ? CONFIG.eliteMaxEntryPrice : CONFIG.tier2MaxEntryPrice;
      if (
        !Number.isFinite(price) ||
        price < minBandPrice ||
        price > maxBandPrice
      ) {
        continue;
      }

      // Accumulated BUY notional on this exact assetId within ±60m (catches passive scale-in chunks!)
      const tokenWindowUsd = (buyEventsByToken.get(assetId) || [])
        .filter((e) => rowTsSec <= 0 || e.tsSec <= 0 || Math.abs(e.tsSec - rowTsSec) <= 3600)
        .reduce((sum, e) => sum + e.usd, 0);
      const accumulatedNotionalUsd = Math.max(whaleNotionalUsd, tokenWindowUsd);

      // Multi-whale Consensus Aggregation (24h rolling window across independent directional whales)
      state.consensusSignals = state.consensusSignals || {};
      const existingSig = state.consensusSignals[assetId];
      const freshWhales =
        existingSig && Date.now() - existingSig.lastSeenAt < 86_400_000
          ? Array.from(new Set([...existingSig.whales, whale.address]))
          : [whale.address];
      state.consensusSignals[assetId] = { whales: freshWhales, lastSeenAt: Date.now() };
      const isConsensusSignal = freshWhales.length >= 2;
      const soloTargetUsd = elite
        ? Math.min(CONFIG.maxTradeUsd, Number((CONFIG.tradeSizeUsd * 1.1).toFixed(2)))
        : Math.max(3.5, Number((CONFIG.tradeSizeUsd * 0.9).toFixed(2)));
      const effectiveOrderSizeUsd = isConsensusSignal
        ? Math.min(CONFIG.maxTradeUsd, Number((CONFIG.tradeSizeUsd * 1.2).toFixed(2)))
        : soloTargetUsd;

      const requiredConvictionUsd = isConsensusSignal ? baseMinNotional : minConvictionUsd;
      // For Tier-2: enforce conviction immediately on accumulated fills.
      // For Tier-1 Elite: enforce base floor ($100) now, then also allow live on-chain position size to satisfy conviction!
      if (!elite && accumulatedNotionalUsd < requiredConvictionUsd) {
        if (accumulatedNotionalUsd >= baseMinNotional) {
          console.log(
            `[SKIPPED LOW CONVICTION] ${whale.displayName} (Tier-2) | ${marketTitle.slice(0, 48)} | $${accumulatedNotionalUsd.toFixed(0)} < $${requiredConvictionUsd.toFixed(0)} (60% of $${medianWhaleNotional.toFixed(0)} median)`
          );
        }
        continue;
      }
      if (elite && accumulatedNotionalUsd < baseMinNotional) {
        continue;
      }

      // Hard-block live in-game sports spreads / O-U / half-period prop hedges
      if (/(?:^|\b)(?:spread\s*:|o\/u\b|over\/under\b|1st half\b|2nd half\b|1st quarter\b|2nd quarter\b|set \d+|game \d+|map \d+|handicap\b)/i.test(marketTitle)) {
        console.log(`[SKIPPED LIVE PROP] ${whale.displayName} | ${marketTitle.slice(0, 56)}`);
        continue;
      }

      // Non-sports directional default: skip sports markets/slugs unless POLY_ALLOW_SPORTS=true
      const category = normalizePolymarketCategory(
        [row.category, row.event_category, row.tag, row.event_slug, marketTitle].filter(Boolean).join(" ")
      );
      if (
        !CONFIG.allowSports &&
        (category === "sports" ||
          /^(nba|nfl|nhl|mlb|epl|cbb|cfb|atp|wta|ufc|cdr|spl|ucl|mls|laliga|bundesliga|seriea|cs2|dota|lol|val)-/i.test(eventKey))
      ) {
        console.log(`[SKIPPED SPORTS] ${whale.displayName} | ${marketTitle.slice(0, 56)}`);
        continue;
      }

      // Time-scoped activity Multi-Leg & NegRisk Conversion/Merge Detector (±10 min around candidate fill)
      // Longer-horizon event hedges are caught by verifyWhaleStillHoldingDirectional()'s 85% live open value check.
      if (eventKey) {
        const eventRows = list.filter((r) => {
          if (String(r?.event_slug ?? r?.event_id ?? "").trim().toLowerCase() !== eventKey) return false;
          const rRawTs = Number(r?.timestamp || 0);
          const rTsSec = rRawTs > 1e12 ? Math.floor(rRawTs / 1000) : rRawTs;
          return rowTsSec <= 0 || rTsSec <= 0 || Math.abs(rTsSec - rowTsSec) <= 600;
        });
        const hasEventArb = eventRows.some((r) => {
          const t = String(r?.type || "").toUpperCase();
          return t === "CONVERSION" || t === "MERGE" || t === "SPLIT";
        });
        const distinctEventAssets = new Set(
          eventRows
            .map((r) => String(r?.position_id ?? r?.asset_id ?? r?.asset ?? r?.token_id ?? ""))
            .filter(Boolean)
        );
        if (hasEventArb || distinctEventAssets.size > 1) {
          console.log(
            `[SKIPPED MULTI-LEG HEDGE] ${whale.displayName} | ${marketTitle.slice(0, 48)} ` +
              `(${distinctEventAssets.size} legs${hasEventArb ? " + CONVERSION/MERGE" : ""} in ${eventKey} within 10m)`
          );
          continue;
        }
      }

      // 1-entry-per-market deduplication: never double-buy split child fills on the same outcome token
      const enteredAssets = new Set(state.enteredAssetIds || []);
      if (enteredAssets.has(assetId)) continue;

      // ALPHA ENGINE v6.2 — LIVE PRE-ENTRY WHALE POSITION, CROSS-EVENT ASSET LADDER & OPEN-BOOK VERIFICATION
      const conditionId = String(row.condition_id || "").trim();
      const liveWhaleCheck = await verifyWhaleStillHoldingDirectional({
        whaleAddress: whale.address,
        assetId,
        conditionId: conditionId || undefined,
        marketTitle,
        eventSlug: eventKey || undefined,
        tradeShares: shares,
        minLiveValueUsd: baseMinNotional,
        elite,
        isConsensus: isConsensusSignal
      });
      if (!liveWhaleCheck.ok) {
        if (liveWhaleCheck.apiError) {
          // Transient Data API failure — release tradeId so next 10s cycle retries instead of dropping a good trade!
          seen.delete(tradeId);
          state.seenTradeIds = state.seenTradeIds.filter((id) => id !== tradeId);
          console.warn(`[RETRY WHALE POS CHECK] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ${liveWhaleCheck.reason}`);
        } else {
          if (String(liveWhaleCheck.reason || "").startsWith("WHALE_EVENT_HEDGED")) {
            whaleArbBlockStreak.set(whale.address, (whaleArbBlockStreak.get(whale.address) || 0) + 1);
          }
          console.log(
            `[BLOCKED WHALE POSITION] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ${liveWhaleCheck.reason}`
          );
        }
        continue;
      }
      whaleArbBlockStreak.set(whale.address, 0);

      // Tier-1 Elite conviction verification (combining 60m scale-in sum AND actual live open position value)
      if (elite && Math.max(accumulatedNotionalUsd, liveWhaleCheck.liveWhaleValueUsd) < requiredConvictionUsd) {
        console.log(
          `[SKIPPED LOW CONVICTION] ${whale.displayName} (Elite) | ${marketTitle.slice(0, 48)} | ` +
            `accum=$${accumulatedNotionalUsd.toFixed(0)} live=$${liveWhaleCheck.liveWhaleValueUsd.toFixed(0)} < $${requiredConvictionUsd.toFixed(0)} (25% of $${medianWhaleNotional.toFixed(0)} median)`
        );
        continue;
      }

      // Fetch live UN-CACHED CLOB book directly (eliminates 15s KV cache lag & postOnly book-cross errors)
      const liveBook = await fetchLiveDirectClobBook(assetId, price);
      const liveAsk = liveBook.bestAsk;
      const liveBid = liveBook.bestBid;
      const spreadCents = liveBook.spreadCents;
      const tickSize = liveBook.tickSize;
      const minOrderSize = liveBook.minOrderSize;

      if (liveAsk < minBandPrice || liveAsk > maxBandPrice) {
        continue;
      }

      // Guard against markets with min_order_size > what our maxTradeUsd can legally buy (e.g. min_order_size=15 @ 70c = $10.50 > $6)
      if (minOrderSize * liveAsk > CONFIG.maxTradeUsd) {
        console.log(
          `[SKIPPED MIN_ORDER_SIZE] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ` +
            `min_order_size=${minOrderSize} sh ($${(minOrderSize * liveAsk).toFixed(2)} > $${CONFIG.maxTradeUsd} maxTradeUsd)`
        );
        continue;
      }

      // Hard slippage runaway guard:
      // - Tier 2: hard cap at 2.0c
      // - Tier 1 Elite: up to 3.0c ONLY if routed as 0%-fee postOnly Maker BID capped at <= whalePrice + 1c (NEVER taker-chases >2c!)
      const runawaySlipCents = Number(Math.max(0, (liveAsk - price) * 100).toFixed(2));
      const maxAllowedSlipCents = elite ? CONFIG.eliteMakerMaxSlippageCents : CONFIG.maxSlippageCents;
      if (runawaySlipCents > maxAllowedSlipCents) {
        console.log(
          `[BLOCKED RUNAWAY SLIP] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ` +
            `whale=${(price * 100).toFixed(1)}c -> liveAsk=${(liveAsk * 100).toFixed(1)}c (+${runawaySlipCents.toFixed(1)}c > ${maxAllowedSlipCents}c max)`
        );
        continue;
      }

      // Hard thin-book spread circuit breaker:
      // - Tier 2 & all Taker fills: strictly <= 5.0c
      // - Tier 1 Elite Maker-Only: up to 8.0c ONLY when resting a 0%-fee postOnly Maker BID (earns spread instead of paying it)
      const maxAllowedSpreadCents = elite ? CONFIG.eliteMakerMaxSpreadCents : CONFIG.maxSpreadCents;
      if (liveBook.source !== "fallback" && spreadCents > maxAllowedSpreadCents) {
        const entry: RunnerJournalEntry = {
          ts: Date.now(),
          mode: CONFIG.mode,
          whaleName: whale.displayName,
          whaleAddress: whale.address,
          marketTitle,
          category,
          side: "BUY",
          whalePrice: price,
          liveAsk,
          sizeUsd: effectiveOrderSizeUsd,
          verdict: "BLOCKED",
          rejectionCode: `SPREAD_TOO_WIDE_${spreadCents.toFixed(1)}c`,
          feeUsd: 0,
          slippageCents: spreadCents,
          combinedDragPct: Number(((spreadCents / (liveAsk * 100)) * 100).toFixed(2)),
          receiptUrl: `${CONFIG.nullclearBaseUrl}/whale/${whale.address}`,
          clobOrderId: null
        };
        state.entries.push(entry);
        appendJournalMarkdown(entry);
        console.log(
          `[BLOCKED SPREAD] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ` +
            `bid=${(liveBid * 100).toFixed(1)}c ask=${(liveAsk * 100).toFixed(1)}c (spread=${spreadCents.toFixed(1)}c > ${maxAllowedSpreadCents}c)`
        );
        continue;
      }

      // ALPHA ENGINE v6 — SMART MAKER-FIRST EXECUTION ROUTER (0% fee + Beat the Whale's Entry Price!):
      // On 5%-fee categories, OR whenever liveAsk > whalePrice, OR whenever Tier-1 Elite uses Maker-only leeway
      // (2.1c-3.0c drift or 5.1c-8.0c spread), rest a 0%-fee postOnly Maker BID strictly < liveAsk!
      const isHighFeeCat = ["tech", "finance", "elections", "sports", "other", "combos", "crypto_short"].includes(category);
      const mustUseMakerForEliteLeeway =
        elite &&
        (runawaySlipCents > CONFIG.maxSlippageCents ||
          (liveBook.source !== "fallback" && spreadCents > CONFIG.maxSpreadCents));
      const maxSafeMakerBid = floorToTickSize(Math.max(tickSize, liveAsk - tickSize), tickSize);
      const makerCapPrice =
        elite && runawaySlipCents > CONFIG.maxSlippageCents
          ? Math.min(price + 0.01, maxSafeMakerBid)
          : Math.min(price, maxSafeMakerBid);
      const candidateMakerBid = floorToTickSize(makerCapPrice, tickSize);
      const canPostMaker =
        candidateMakerBid < liveAsk &&
        candidateMakerBid >= minBandPrice &&
        liveBook.source !== "fallback";
      if (mustUseMakerForEliteLeeway && !canPostMaker) {
        console.log(
          `[BLOCKED ELITE MAKER-ONLY] ${whale.displayName} | ${marketTitle.slice(0, 48)} | cannot post safe maker bid below liveAsk`
        );
        continue;
      }
      const useMakerEntry = canPostMaker && (mustUseMakerForEliteLeeway || isHighFeeCat || liveAsk > price + 0.005);
      const makerBidPrice = candidateMakerBid;
      const inQuietSpell = Date.now() - (state.lastFillAt || state.startedAt) >= CONFIG.drySpellExpandHours * 3_600_000;
      const makerTtlMs = elite
        ? inQuietSpell
          ? CONFIG.eliteDrySpellMakerTtlMs
          : CONFIG.eliteMakerEntryTtlMs
        : CONFIG.makerEntryTtlMs;

      // Reconcile final order size with Polymarket's 5-share minimum (and +3% taker share-fee buffer on taker BUYs)
      // so $4 test sizing never submits < min_order_size or ends up holding 4.94 unsellable dust shares!
      const plannedPrice = useMakerEntry ? makerBidPrice : liveAsk;
      const minRequiredBuyShares = useMakerEntry ? minOrderSize : Math.ceil(minOrderSize * 1.03 * 100) / 100;
      const minRequiredBuyUsd = Number((minRequiredBuyShares * plannedPrice).toFixed(2));
      if (minRequiredBuyUsd > CONFIG.maxTradeUsd) {
        console.log(
          `[SKIPPED MIN_ORDER_SIZE] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ` +
            `${minRequiredBuyShares} sh @ ${(plannedPrice * 100).toFixed(1)}c ($${minRequiredBuyUsd.toFixed(2)} > $${CONFIG.maxTradeUsd} maxTradeUsd)`
        );
        continue;
      }
      const finalOrderSizeUsd = Math.min(CONFIG.maxTradeUsd, Math.max(effectiveOrderSizeUsd, minRequiredBuyUsd));

      // Step 1: Evaluate through NullClear EIP-712 Policy Co-Signer (always emits public receipt & Dodged Bullet)
      // Pass real live 24h spend & loss so maxDailySpendUsd & maxDailyLossUsd circuit breakers actually fire in LIVE mode!
      const liveAccountState =
        CONFIG.mode === "live" ? await fetchLiveAccountState24h() : undefined;
      const evalResp = await fetchJson<any>(`${CONFIG.nullclearBaseUrl}/api/poly/terminal/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: CONFIG.walletAddress || CONFIG.userId,
          walletAddress: CONFIG.walletAddress || undefined,
          mode: CONFIG.mode,
          whaleAddress: whale.address,
          assetId,
          marketTitle,
          category,
          side: "BUY",
          orderSizeUsd: finalOrderSizeUsd,
          triggerPrice: price,
          liveBookAsk: useMakerEntry ? makerBidPrice : liveAsk,
          tickSize,
          postOnly: useMakerEntry,
          accountStateOverride: liveAccountState
        })
      });

      if (!evalResp?.success) {
        console.error(`[WARN] Policy check failed for ${marketTitle}:`, evalResp?.error || "Unknown error");
        continue;
      }

      let clobOrderId: string | null = null;
      if (evalResp.verdict === "ALLOWED" && CONFIG.mode === "live") {
        const execPrice = useMakerEntry ? makerBidPrice : evalResp.evaluation.executionPrice;
        const liveExec = await submitLocalClobOrder({
          tokenId: assetId,
          side: "BUY",
          price: execPrice,
          sizeUsd: finalOrderSizeUsd,
          tickSize,
          minOrderSize,
          postOnly: useMakerEntry
        });
        if (liveExec.ok) {
          clobOrderId = liveExec.orderId || null;
          state.enteredAssetIds = [...(state.enteredAssetIds || []), assetId];
          state.lastFillAt = Date.now();
          state.positionOrigins = state.positionOrigins || {};
          state.positionOrigins[assetId] = {
            whaleAddress: whale.address,
            whaleName: whale.displayName,
            conditionId,
            whaleInitialShares: liveWhaleCheck.liveWhaleShares,
            entryPrice: execPrice,
            enteredAt: Date.now()
          };
          if (useMakerEntry && clobOrderId) {
            state.pendingMakerEntries = [
              ...(state.pendingMakerEntries || []),
              { orderId: clobOrderId, assetId, marketTitle, createdAt: Date.now(), ttlMs: makerTtlMs }
            ];
          }
          console.log(
            `[${useMakerEntry ? "LIVE MAKER 0%-FEE RESTED" : "LIVE FILLED"}${elite ? " ELITE" : ""}${isConsensusSignal ? " CONSENSUS 2X+" : ""}] ` +
              `${marketTitle} @ ${(execPrice * 100).toFixed(1)}c ($${finalOrderSizeUsd}) | ` +
              `whaleHolding=${liveWhaleCheck.liveWhaleShares.toFixed(0)}sh (${liveWhaleCheck.directionalSharePct}% dir) | orderId=${clobOrderId}`
          );
        } else {
          console.error(`[LIVE EXEC ERROR] ${marketTitle}: ${liveExec.error}`);
        }
      } else if (evalResp.verdict === "ALLOWED" && CONFIG.mode === "paper") {
        state.enteredAssetIds = [...(state.enteredAssetIds || []), assetId];
      }

      const entry: RunnerJournalEntry = {
        ts: Date.now(),
        mode: CONFIG.mode,
        whaleName: isConsensusSignal ? `${whale.displayName} (2X CONSENSUS)` : whale.displayName,
        whaleAddress: whale.address,
        marketTitle,
        category,
        side: "BUY",
        whalePrice: price,
        liveAsk: useMakerEntry ? makerBidPrice : liveAsk,
        sizeUsd: finalOrderSizeUsd,
        verdict: evalResp.verdict,
        rejectionCode: evalResp.evaluation?.primaryRejectionCode || null,
        feeUsd: Number(evalResp.evaluation?.polymarketFeeUsd || 0),
        slippageCents: Number(evalResp.evaluation?.slippageCents || 0),
        combinedDragPct: Number(evalResp.evaluation?.combinedFeeDragPct || 0),
        receiptUrl: evalResp.receiptUrl,
        clobOrderId
      };
      state.entries.push(entry);
      appendJournalMarkdown(entry);

      console.log(
        `[${entry.verdict}] ${whale.displayName} | ${marketTitle.slice(0, 48)} | ` +
          `${(price * 100).toFixed(1)}c -> ${(liveAsk * 100).toFixed(1)}c | drag=${entry.combinedDragPct.toFixed(2)}% | ${entry.receiptUrl}`
      );
    }
  }

  saveState(state);
}

/**
 * Quality-Upgrading Adaptive Watchlist & Continuous Elite Scouting:
 * 1. Every 60 min (ALWAYS ON): Re-audits watched whales (evicts degraded < 72 or shifted arbers,
 *    and dynamically promotes/demotes Tier-1 Elite >= 90 status as scores change).
 * 2. Every 60 min (ALWAYS ON — even when actively filling): Scouts NullClear's live leaderboard
 *    (continuously fed 24/7 by our 15-min Polymarket discovery cron) for newly discovered
 *    DIRECTIONAL_ALPHA Grade-A (>= 90) whales. Promotes them immediately — replacing the
 *    lowest-scored Tier-2 (< 90) whale if already at cap!
 * 3. Dry-Spell Behavior (NO MORE DILUTING DOWN TO SCORE 72):
 *    - 4h-12h quiet: Keeps focus strictly on Tier-1 Elite >= 90 whales (automatically extends
 *      Elite maker TTL from 12m -> 15m) instead of adding weak whales.
 *    - 12h+ completely quiet: May promote at most 1 verified DIRECTIONAL_ALPHA Grade-A (>= 85)
 *      active whale (cap 8). NEVER auto-adds < 85 whales during dry spells.
 */
let lastAdaptCheckAt = 0;
let lastEliteScoutAt = 0;
let lastHealthAuditAt = Date.now();
const whaleArbBlockStreak = new Map<string, number>();
const runtimeEvictedWhales = new Set<string>();

async function verifyScoutedWhaleOnChain(
  cand: {
    address: string;
    displayName: string;
    copyabilityGrade: string;
    copyabilityScore: number;
    netCopierPnlUsd: number;
  },
  minPrice: number,
  maxPrice: number,
  minTokenUsd: number,
  lookbackHours: number
): Promise<{ ok: boolean; wrLabel: string; activeMarkets: number }> {
  const addr = cand.address.toLowerCase();
  const [actResp, closedResp, redeemResp] = await Promise.all([
    fetchJson<any>(`https://data-api.polymarket.com/v2/activity?user=${encodeURIComponent(addr)}&limit=60`),
    fetchJson<any>(`https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(addr)}&status=CLOSED&limit=60`),
    fetchJson<any>(`https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(addr)}&status=REDEEMABLE&limit=60`)
  ]);
  const list: any[] = Array.isArray(actResp?.data) ? actResp.data : [];
  const convCount = list.filter((r) => String(r?.type || "").toUpperCase() === "CONVERSION").length;
  const mergeCount = list.filter((r) => String(r?.type || "").toUpperCase() === "MERGE").length;
  if (convCount >= 2 || (list.length > 0 && (convCount + mergeCount) / list.length >= 0.12)) {
    return { ok: false, wrLabel: "ARB", activeMarkets: 0 };
  }

  // Extended-period true win-rate floor (CLOSED + REDEEMABLE) when >= 15 resolved positions exist
  const posMap = new Map<string, any>();
  for (const p of [...(closedResp?.data || []), ...(redeemResp?.data || [])]) {
    const k = String(p?.token_id || p?.asset_id || "");
    if (k && !posMap.has(k)) posMap.set(k, p);
  }
  let wins = 0;
  let losses = 0;
  for (const p of posMap.values()) {
    const pnl = Number(p?.total_pnl ?? p?.realized_pnl ?? 0);
    if (pnl > 0.01) wins += 1;
    else if (pnl < -0.01) losses += 1;
  }
  if (wins + losses >= 15 && wins / (wins + losses) < 0.48) {
    return { ok: false, wrLabel: "LOW_WR", activeMarkets: 0 };
  }

  // Aggregate per-token BUY notional in lookback window (catches passive scale-in whales like CoffeeDespiser!)
  const cutoffSec = Math.floor((Date.now() - lookbackHours * 3_600_000) / 1000);
  const perTokenUsd = new Map<string, number>();
  for (const r of list) {
    if (String(r?.type || "").toUpperCase() !== "TRADE") continue;
    if (String(r?.side || "").toUpperCase() !== "BUY") continue;
    const tsRaw = Number(r?.timestamp || 0);
    const tsSec = tsRaw > 1e12 ? Math.floor(tsRaw / 1000) : tsRaw;
    if (tsSec < cutoffSec) continue;
    const p = Number(r?.price || 0);
    if (p < minPrice || p > maxPrice) continue;
    const title = String(r?.title || "");
    const isProp = /(?:^|\b)(?:spread\s*:|o\/u\b|over\/under\b|1st half\b|2nd half\b|1st quarter\b|2nd quarter\b|set \d+|game \d+|map \d+|handicap\b)/i.test(title);
    if (isProp) continue;
    const eventKey = String(r?.event_slug ?? r?.event_id ?? "").trim().toLowerCase();
    const cat = normalizePolymarketCategory([r?.category, r?.event_category, r?.tag, eventKey, title].filter(Boolean).join(" "));
    if (
      !CONFIG.allowSports &&
      (cat === "sports" || /^(nba|nfl|nhl|mlb|epl|cbb|cfb|atp|wta|ufc|cdr|spl|ucl|mls|laliga|bundesliga|seriea|cs2|dota|lol|val)-/i.test(eventKey))
    ) {
      continue;
    }
    const tok = String(r?.position_id ?? r?.asset_id ?? r?.token_id ?? title);
    const usd = Number(r?.usdc_size || p * Number(r?.size || 0));
    perTokenUsd.set(tok, (perTokenUsd.get(tok) || 0) + usd);
  }
  const qualifiedMarkets = Array.from(perTokenUsd.values()).filter((v) => v >= minTokenUsd).length;
  const wrLabel = wins + losses > 0 ? `${Math.round((wins / (wins + losses)) * 100)}% WR (${wins}W/${losses}L)` : "WR N/A";
  return { ok: qualifiedMarkets >= 1, wrLabel, activeMarkets: qualifiedMarkets };
}

async function adaptWatchlist(
  whales: WatchedWhaleTarget[],
  coreWhales: WatchedWhaleTarget[],
  state: RunnerState
): Promise<WatchedWhaleTarget[]> {
  let lbCache: Array<{
    address: string;
    displayName: string;
    copyabilityGrade: string;
    copyabilityScore: number;
    netCopierPnlUsd: number;
    redFlagCount: number;
    whaleArchetype?: string;
    resolvedWinRatePct?: number | null;
  }> | null = null;

  const getLeaderboard = async () => {
    if (lbCache) return lbCache;
    const lb = await fetchJson<{ success: boolean; whales: any[] }>(
      `${CONFIG.nullclearBaseUrl}/api/poly/leaderboard?limit=100`
    );
    lbCache = Array.isArray(lb?.whales) ? lb.whales : [];
    return lbCache;
  };

  // 1. Periodic 60-minute live grade & arber re-audit: evicts degraded (< minCopyabilityScore) or shifted arbers
  if (Date.now() - lastHealthAuditAt >= 3_600_000) {
    lastHealthAuditAt = Date.now();
    const lbList = await getLeaderboard();
    const lbMap = new Map(lbList.map((w) => [w.address.toLowerCase(), w]));
    const healthy: WatchedWhaleTarget[] = [];
    for (const w of whales) {
      if (EXCLUDED_WHALES.has(w.address) || runtimeEvictedWhales.has(w.address)) continue;
      const streak = whaleArbBlockStreak.get(w.address) || 0;
      if (streak >= 10) {
        runtimeEvictedWhales.add(w.address);
        console.log(
          `[WATCHLIST EVICT ARB/HEDGE] ${w.displayName} (${w.address}) hit ${streak} consecutive arb/hedge blocks with 0 clean fills`
        );
        continue;
      }
      let score = lbMap.get(w.address)?.copyabilityScore;
      let grade = lbMap.get(w.address)?.copyabilityGrade;
      let archetype = lbMap.get(w.address)?.whaleArchetype;
      if (score === undefined) {
        const live = await fetchJson<any>(`${CONFIG.nullclearBaseUrl}/api/poly/whale/${encodeURIComponent(w.address)}`);
        score = live?.whale?.copyabilityScore;
        grade = live?.whale?.copyabilityGrade;
        archetype = live?.whale?.report?.whaleArchetype;
      }
      if (archetype && archetype !== "DIRECTIONAL_ALPHA") {
        console.log(
          `[WATCHLIST EVICT ARCHETYPE] ${w.displayName} (${w.address}) shifted to ${archetype} (only DIRECTIONAL_ALPHA allowed)`
        );
        continue;
      }
      if (typeof score === "number" && score < CONFIG.minCopyabilityScore) {
        console.log(
          `[WATCHLIST EVICT] ${w.displayName} (${w.address}) degraded to Grade ${grade || "?"}/${score} (< ${CONFIG.minCopyabilityScore})`
        );
        continue;
      }
      healthy.push({ ...w, score: score ?? w.score, grade: grade ?? w.grade });
    }
    if (healthy.length > 0) {
      whales = healthy.sort((a, b) => b.score - a.score);
    }
  }

  // 2. CONTINUOUS HOURLY ELITE SCOUTING (ALWAYS ON — even when actively filling!):
  // Discovers newly rising Grade-A (>= 90) DIRECTIONAL_ALPHA whales from NullClear's leaderboard
  // and promotes them immediately (replacing the lowest-scored Tier-2 < 90 whale when at cap!).
  if (Date.now() - lastEliteScoutAt >= 3_600_000) {
    lastEliteScoutAt = Date.now();
    const lbList = await getLeaderboard();
    const currentSet = new Set(whales.map((w) => w.address.toLowerCase()));
    const eliteCandidates = lbList
      .filter(
        (w) =>
          !currentSet.has(w.address.toLowerCase()) &&
          !SEED_DEMO_ADDRESSES.has(w.address.toLowerCase()) &&
          !EXCLUDED_WHALES.has(w.address.toLowerCase()) &&
          !runtimeEvictedWhales.has(w.address.toLowerCase()) &&
          (!w.whaleArchetype || w.whaleArchetype === "DIRECTIONAL_ALPHA") &&
          String(w.copyabilityGrade || "").toUpperCase() === "A" &&
          Number(w.copyabilityScore || 0) >= CONFIG.eliteMinScore &&
          Number(w.netCopierPnlUsd || 0) > 0 &&
          Number(w.redFlagCount || 0) <= 1
      )
      .sort((a, b) => b.copyabilityScore - a.copyabilityScore || b.netCopierPnlUsd - a.netCopierPnlUsd);

    for (const cand of eliteCandidates.slice(0, 25)) {
      const check = await verifyScoutedWhaleOnChain(
        cand,
        CONFIG.eliteMinEntryPrice,
        CONFIG.eliteMaxEntryPrice,
        CONFIG.eliteMinWhaleNotionalUsd,
        72
      );
      if (!check.ok) continue;

      const promoted: WatchedWhaleTarget = {
        address: cand.address.toLowerCase(),
        displayName: cand.displayName,
        grade: cand.copyabilityGrade,
        score: cand.copyabilityScore
      };

      // Decide placement: fill open slot, OR replace lowest-scored Tier-2 (< 90) whale, OR grow up to maxWhalesCap
      const tier2Sorted = whales.filter((w) => !isEliteWhale(w)).sort((a, b) => a.score - b.score);
      let nextWhales: WatchedWhaleTarget[] | null = null;
      let replacedLabel = "";

      if (whales.length < CONFIG.activeWhalesCap) {
        nextWhales = [...whales, promoted];
      } else if (tier2Sorted.length > 0) {
        const dropped = tier2Sorted[0];
        nextWhales = [...whales.filter((w) => w.address !== dropped.address), promoted];
        replacedLabel = ` (upgraded over Tier-2 ${dropped.displayName} [${dropped.grade}/${dropped.score}])`;
      } else if (whales.length < CONFIG.maxWhalesCap) {
        nextWhales = [...whales, promoted];
      }

      if (nextWhales) {
        await pollOnce([promoted], state, true);
        state.warmStartedWhales = Array.from(
          new Set([...(state.warmStartedWhales || []), promoted.address])
        );
        saveState(state);
        nextWhales.sort((a, b) => b.score - a.score);
        console.log(
          `[ELITE SCOUT PROMOTED] Added ${promoted.displayName} [TIER-1 ELITE | Grade ${promoted.grade}/${promoted.score} | ${check.wrLabel}]` +
            `${replacedLabel} (${check.activeMarkets} active market(s) in 72h; watching ${nextWhales.length})`
        );
        whales = nextWhales;
        break; // Promote at most 1 new Elite whale per hourly scout cycle
      }
    }
  }

  const dryFallbackMs = CONFIG.drySpellFallbackExpandHours * 3_600_000;
  const dryMs = CONFIG.drySpellExpandHours * 3_600_000;
  const sinceFillMs = Date.now() - (state.lastFillAt || state.startedAt);

  // Active hours resumed -> trim back to activeWhalesCap (while keeping ALL Tier-1 Elite >= 90 whales!)
  if (sinceFillMs < dryMs && whales.length > CONFIG.activeWhalesCap) {
    const eliteList = whales.filter((w) => isEliteWhale(w)).sort((a, b) => b.score - a.score);
    const nonEliteList = whales.filter((w) => !isEliteWhale(w)).sort((a, b) => b.score - a.score);
    const keepCount = Math.max(CONFIG.activeWhalesCap, Math.min(CONFIG.maxWhalesCap, eliteList.length));
    const trimmed = [...eliteList, ...nonEliteList].slice(0, keepCount);
    if (trimmed.length < whales.length) {
      console.log(
        `[ADAPT] Active fills resumed -> focusing back on top ${trimmed.length} whales (${trimmed.map((w) => w.displayName).join(", ")})`
      );
      return trimmed;
    }
  }

  // 3. Active Dry-Spell Fallback:
  // After drySpellExpandHours (default 4h) quiet, scans up to 30 leaderboard whales (score >= minCopyabilityScore)
  // to find genuinely active directional whales (skipping dormant high-score election wallets).
  if (
    sinceFillMs >= dryMs &&
    whales.length < CONFIG.maxWhalesCap &&
    Date.now() - lastAdaptCheckAt >= 3_600_000
  ) {
    lastAdaptCheckAt = Date.now();
    const lbList = await getLeaderboard();
    const currentSet = new Set(whales.map((w) => w.address.toLowerCase()));
    const pool = lbList
      .filter(
        (w) =>
          !currentSet.has(w.address.toLowerCase()) &&
          !SEED_DEMO_ADDRESSES.has(w.address.toLowerCase()) &&
          !EXCLUDED_WHALES.has(w.address.toLowerCase()) &&
          !runtimeEvictedWhales.has(w.address.toLowerCase()) &&
          (!w.whaleArchetype || w.whaleArchetype === "DIRECTIONAL_ALPHA") &&
          Number(w.copyabilityScore || 0) >= CONFIG.minCopyabilityScore &&
          Number(w.netCopierPnlUsd || 0) > 0 &&
          Number(w.redFlagCount || 0) <= 1
      )
      .sort((a, b) => b.copyabilityScore - a.copyabilityScore || b.netCopierPnlUsd - a.netCopierPnlUsd);

    for (const cand of pool.slice(0, 30)) {
      const check = await verifyScoutedWhaleOnChain(
        cand,
        CONFIG.eliteMinEntryPrice,
        CONFIG.eliteMaxEntryPrice,
        CONFIG.minWhaleNotionalUsd,
        72
      );
      if (!check.ok) continue;

      const promoted: WatchedWhaleTarget = {
        address: cand.address.toLowerCase(),
        displayName: cand.displayName,
        grade: cand.copyabilityGrade,
        score: cand.copyabilityScore
      };
      await pollOnce([promoted], state, true);
      state.warmStartedWhales = Array.from(
        new Set([...(state.warmStartedWhales || []), promoted.address])
      );
      saveState(state);
      console.log(
        `[ADAPT] Quiet ${CONFIG.drySpellExpandHours}h -> added ${promoted.displayName} ` +
          `[${promoted.grade}/${promoted.score} | ${check.wrLabel}] (watching ${whales.length + 1}/${CONFIG.maxWhalesCap})`
      );
      return [...whales, promoted].sort((a, b) => b.score - a.score);
    }
  }

  return whales.length > 0 ? whales : coreWhales;
}

async function main() {
  const state = loadState();
  if (process.argv.includes("--summary")) {
    printPublicSummary(state);
    return;
  }

  const eliteSoloUsd = Math.min(CONFIG.maxTradeUsd, Number((CONFIG.tradeSizeUsd * 1.1).toFixed(2)));
  const tier2SoloUsd = Math.max(3.5, Number((CONFIG.tradeSizeUsd * 0.9).toFixed(2)));
  const consensusUsd = Math.min(CONFIG.maxTradeUsd, Number((CONFIG.tradeSizeUsd * 1.2).toFixed(2)));
  console.log("=== NullClear Poly Alpha Engine v6.2 (Trade-Level Strategy Filters + Tier-1 Elite Sensitivity) ===");
  console.log(
    `Mode: ${CONFIG.mode.toUpperCase()} | Bankroll: $${CONFIG.bankrollUsd} | Elite(>=${CONFIG.eliteMinScore}): $${eliteSoloUsd} solo / 15c-88c / 3c maker-slip / 8c maker-spread / 12m TTL (10s poll) | ` +
      `Tier-2: $${tier2SoloUsd} solo / 25c-82c / 2c slip / 5c spread / 5m TTL (20s poll) | 2x Consensus: $${consensusUsd} (cap $${CONFIG.maxTradeUsd}) | Daily Cap: $${CONFIG.maxDailySpendUsd} | Sports: ${CONFIG.allowSports ? "ON" : "BLOCKED"} | AssetLadderGuard: ON | OpenBookConviction: ON`
  );

  if (CONFIG.mode === "live" && !CONFIG.privateKey) {
    console.error("ERROR: POLY_RUNNER_MODE=live requires local POLY_PRIVATE_KEY in .env.poly-runner.");
    process.exit(1);
  }

  await syncNullClearPolicy();
  const coreWhales = await resolveTopWhales();
  let whales = [...coreWhales].sort((a, b) => b.score - a.score).slice(0, CONFIG.activeWhalesCap);
  if (whales.length === 0) {
    console.error("No eligible Grade A/B whales found on leaderboard. Set POLY_WATCH_WHALES=0x... to specify wallets manually.");
    process.exit(1);
  }

  console.log("Watching Top Copyable Whales:");
  for (const w of whales) {
    const tierTag = isEliteWhale(w) ? "TIER-1 ELITE" : "Tier-2";
    console.log(`  - ${w.displayName} (${w.address}) [${tierTag} | Grade ${w.grade} / ${w.score}]`);
  }

  const warmSet = new Set(state.warmStartedWhales || []);
  const uninitializedWhales = whales.filter((w) => !warmSet.has(w.address));
  if (uninitializedWhales.length > 0) {
    console.log(`Warm-starting ${uninitializedWhales.length} newly watched whale(s) so only fresh incoming trades are copied...`);
    await pollOnce(uninitializedWhales, state, true);
    state.warmStartedWhales = Array.from(new Set([...(state.warmStartedWhales || []), ...uninitializedWhales.map((w) => w.address)]));
    saveState(state);
    console.log(`Warm-start complete (${state.seenTradeIds.length} historical trades indexed). Watching live every ${CONFIG.pollIntervalMs / 1000}s...\n`);
  }

  if (process.argv.includes("--once")) {
    await pollOnce(whales, state, false);
    printPublicSummary(state);
    return;
  }

  // Continuous loop
  while (true) {
    whales = await adaptWatchlist(whales, coreWhales, state);
    await cancelStaleMakerEntries(state);
    await pollOnce(whales, state, false);
    await monitorWhalePositionExits(state);
    await checkTakeProfitLimits(state);
    await new Promise((r) => setTimeout(r, CONFIG.pollIntervalMs));
  }
}

export function __setTestHooks(hooks: {
  clobClient?: { Side: any; OrderType: any; client: any } | null;
  resetThrottleTimers?: boolean;
  resetExitPollThrottleOnly?: boolean;
}) {
  if (hooks.clobClient !== undefined) cachedClobClient = hooks.clobClient;
  if (hooks.resetExitPollThrottleOnly) {
    lastWhaleExitCheckAt = 0;
  }
  if (hooks.resetThrottleTimers) {
    lastWhaleExitCheckAt = 0;
    lastAdaptCheckAt = 0;
    lastEliteScoutAt = 0;
    lastHealthAuditAt = 0;
    pollCycleCount = 0;
    cachedPositions = { ts: 0, list: [] };
    cachedLiveAccountState = { ts: 0, rolling24hSpendUsd: 0, dailyRealizedAndMtmLossUsd: 0 };
    whaleExitStrikeCounts.clear();
    lastArbSkipLogAt.clear();
    whaleOpenBookCache.clear();
  }
}

export {
  CONFIG,
  EXCLUDED_WHALES,
  isEliteWhale,
  extractUnderlyingAsset,
  fetchLiveDirectClobBook,
  verifyWhaleStillHoldingDirectional,
  cancelStaleMakerEntries,
  monitorWhalePositionExits,
  checkTakeProfitLimits,
  pollOnce,
  adaptWatchlist
};

if (process.env.POLY_RUNNER_DISABLE_AUTO_MAIN !== "true") {
  main().catch((err) => {
    console.error("Fatal runner error:", err);
    process.exit(1);
  });
}
