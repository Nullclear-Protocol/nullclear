/**
 * NullClear — 2026 Polymarket CLOB V2 Math, Fee Engine, Copy-Tax Simulator & Policy Guardrails
 *
 * Strictly enforces late-2026 Polymarket V2 protocol constraints:
 * - Collateral: pUSD on Polygon (chainId 137)
 * - Data API: https://data-api.polymarket.com/v2 (v1 returns HTTP 410)
 * - CLOB V2 order struct: no user-settable feeRateBps, nonce, or taker; millisecond timestamp;
 *   builder attribution via 32-byte hex `builder` field (NULLCLEAR_BUILDER_CODE)
 * - Exact tick-size price flooring (never naive 2-decimal rounding)
 * - Exact 2026 category taker fee formula: shares * feeRate * price * (1 - price)
 */

export const POLYMARKET_CHAIN_ID = 137 as const;
export const POLYMARKET_COLLATERAL = "pUSD" as const;

export const POLYMARKET_ENDPOINTS = {
  gamma: "https://gamma-api.polymarket.com",
  clob: "https://clob.polymarket.com",
  dataV2: "https://data-api.polymarket.com/v2",
  relayerV2: "https://relayer-v2.polymarket.com",
  wsMarket: "wss://ws-subscriptions-clob.polymarket.com/ws/market"
} as const;

export const POLYMARKET_SIGNATURE_TYPES = {
  EOA: 0,
  POLY_PROXY: 1,
  POLY_GNOSIS_SAFE: 2,
  POLY_1271_DEPOSIT_WALLET: 3
} as const;

export type PolymarketCategory =
  | "crypto_short"
  | "crypto"
  | "elections"
  | "sports"
  | "finance"
  | "tech"
  | "combos"
  | "politics"
  | "economics"
  | "culture"
  | "weather"
  | "mentions"
  | "geopolitics"
  | "other";

/**
 * Nov 20, 2026 Polymarket International category taker fee rates.
 * Formula: takerFeeUsd = shares * feeRate * price * (1 - price)
 * - 0.05 (up to $1.25 / 100 shares @ $0.50 = 2.5% of spend): Sports, BTC/ETH 5m/15m Short Crypto, Elections, Finance, Tech, Combos, Other / General
 * - 0.01 (up to $0.25 / 100 shares @ $0.50 = 0.5% of spend): Non-election Politics, Standard Crypto, Economics, Culture, Weather, Mentions
 * - 0.00 ($0.00 fee): Geopolitics
 * Always override with live API fee metadata when present.
 */
export const POLYMARKET_2026_FEE_RATES: Readonly<Record<PolymarketCategory, number>> = {
  crypto_short: 0.05,
  sports: 0.05,
  elections: 0.05,
  finance: 0.05,
  tech: 0.05,
  combos: 0.05,
  politics: 0.01,
  crypto: 0.01,
  economics: 0.01,
  culture: 0.01,
  weather: 0.01,
  mentions: 0.01,
  other: 0.05,
  geopolitics: 0.0
};

/** Official USDC contract addresses accepted for Non-Custodial NullClear Poly Passes */
export const POLYMARKET_USDC_CONTRACTS = {
  polygon: [
    "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", // Native Polygon USDC
    "0x2791bca1f2de4661ed88a30c99a7a9449aa84174" // Bridged Polygon USDC.e
  ],
  base: [
    "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" // Native Base USDC
  ]
} as const;

export type PolyPassTier = "starter" | "pro";
export type PolyPassBillingCycle = "30d" | "90d";
export type PolyPaymentChain = "polygon" | "base";

export interface PolyPassPlanSpec {
  id: `${PolyPassTier}_${PolyPassBillingCycle}`;
  tier: PolyPassTier;
  billingCycle: PolyPassBillingCycle;
  durationDays: number;
  priceUsdc: number;
  partnerCommissionUsdc: number; // 50% lifetime rev-share for approved partners
  name: string;
  tagline: string;
  savingsNote?: string;
}

/**
 * Partner-safe pricing tiers (zero Stripe, Polygon USDC default + Base USDC).
 * Positioned strictly as Copy-Tax Forensics & Non-Custodial Guarded Execution —
 * complementary to whale-alert apps & Discord channels (never competing with them).
 */
export const POLY_PASS_PLANS: Readonly<Record<PolyPassPlanSpec["id"], PolyPassPlanSpec>> = {
  starter_30d: {
    id: "starter_30d",
    tier: "starter",
    billingCycle: "30d",
    durationDays: 30,
    priceUsdc: 39,
    partnerCommissionUsdc: 19.5,
    name: "Starter — Policy Guard & Forensics",
    tagline: "Unlimited C-Score audits, 3-Mode EIP-712 guardrails, Dodged Bullets ledger, Paper Terminal & BYO JSON/Discord webhook bridge."
  },
  starter_90d: {
    id: "starter_90d",
    tier: "starter",
    billingCycle: "90d",
    durationDays: 90,
    priceUsdc: 99,
    partnerCommissionUsdc: 49.5,
    name: "Starter — 90-Day Pass",
    tagline: "3 full months of Policy Guard & Forensics with zero monthly renewal friction.",
    savingsNote: "Save 15% vs 30-day"
  },
  pro_30d: {
    id: "pro_30d",
    tier: "pro",
    billingCycle: "30d",
    durationDays: 30,
    priceUsdc: 99,
    partnerCommissionUsdc: 49.5,
    name: "Pro — Guarded Execution & Auto-Copy Beta",
    tagline: "Everything in Starter + Non-Custodial Live CLOB V2 Execution, User-Approved Multi-Wallet Risk Profiles & Priority Guarded Auto-Copy Beta."
  },
  pro_90d: {
    id: "pro_90d",
    tier: "pro",
    billingCycle: "90d",
    durationDays: 90,
    priceUsdc: 249,
    partnerCommissionUsdc: 124.5,
    name: "Pro — 90-Day Pass",
    tagline: "3 full months of Guarded Execution & Priority Auto-Copy Beta with one Polygon/Base USDC transfer.",
    savingsNote: "Save 16% vs 30-day"
  }
};

export type PolyRiskModeId = "strict" | "balanced" | "degen";

export interface PolyRiskModePreset {
  id: PolyRiskModeId;
  label: string;
  description: string;
  warning?: string;
  maxSlippageCents: number;
  maxFeeDragPct: number;
  makerOnlyMode: boolean;
  blockedCategories: PolymarketCategory[];
}

export const POLY_RISK_MODES: Readonly<Record<PolyRiskModeId, PolyRiskModePreset>> = {
  strict: {
    id: "strict",
    label: "Strict Guard",
    description: "Max 1.0¢ slippage, max 1.5% total Copy-Tax drag, blocks 5m/15m short-interval crypto & combos.",
    maxSlippageCents: 1.0,
    maxFeeDragPct: 1.5,
    makerOnlyMode: false,
    blockedCategories: ["crypto_short", "combos"]
  },
  balanced: {
    id: "balanced",
    label: "Balanced Guard",
    description: "Max 2.0¢ slippage, max 3.0% Copy-Tax drag, blocks 5m/15m crypto scalping traps.",
    maxSlippageCents: 2.0,
    maxFeeDragPct: 3.0,
    makerOnlyMode: false,
    blockedCategories: ["crypto_short"]
  },
  degen: {
    id: "degen",
    label: "Degen Override",
    description: "Wide 8.0¢ slippage and 12.0% fee-drag ceiling across all categories. User accepts full taker bleed.",
    warning: "WARNING: Degen Mode disables Copy-Tax protection. You may lose 2.5%–8%+ per fill to fees and slippage.",
    maxSlippageCents: 8.0,
    maxFeeDragPct: 12.0,
    makerOnlyMode: false,
    blockedCategories: []
  }
};

/**
 * Polymarket International Compliance Geoblocking Matrix (Nov 2026).
 * Enforced strictly on Live Execution endpoints (`mode === "live"`).
 * Read-only analytics (/leaderboard, /whale, /calculator) remain accessible for research.
 */
export const POLYMARKET_BLOCKED_COUNTRIES = new Set<string>([
  "CU", "IR", "KP", "SY", // OFAC full block
  "US", "UM", // United States (separate CFTC US venue)
  "GB", "FR", "DE", "IT", "BE", "PL", "SK", "BY", "RU", // Restricted Europe & UK
  "AU", "NZ", "SG", "TW", "TH", // Restricted APAC
  "AR", "BR", "NI", "VE", // Restricted Americas
  "IQ", "LB", "LY", "YE", "BI", "CF", "CD", "ET", "MM", "SO", "SS", "SD", "ZW" // Restricted MEA
]);

export const POLYMARKET_RESTRICTED_SUBREGIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  CA: new Set(["ON", "QC", "BC", "AB"]),
  UA: new Set(["43", "14", "09", "CRIMEA", "DONETSK", "LUHANSK"])
};

export interface PolymarketGeoCheckResult {
  allowed: boolean;
  country: string;
  region: string | null;
  reason: string | null;
}

export function checkPolymarketGeoCompliance(
  countryCode?: string | null,
  regionCode?: string | null
): PolymarketGeoCheckResult {
  const country = String(countryCode || "").trim().toUpperCase();
  const region = regionCode ? String(regionCode).trim().toUpperCase() : null;

  if (!country || country === "XX" || country === "T1") {
    return { allowed: true, country: country || "UNKNOWN", region, reason: null };
  }
  if (POLYMARKET_BLOCKED_COUNTRIES.has(country)) {
    return {
      allowed: false,
      country,
      region,
      reason: `Live Polymarket International execution is restricted in jurisdiction ${country}. Read-only whale analytics, Copy-Tax Calculator, and Paper Mode remain available.`
    };
  }
  const restrictedRegions = POLYMARKET_RESTRICTED_SUBREGIONS[country];
  if (restrictedRegions && region && restrictedRegions.has(region)) {
    return {
      allowed: false,
      country,
      region,
      reason: `Live Polymarket International execution is restricted in ${country}-${region}. Read-only analytics and Paper Mode remain available.`
    };
  }
  return { allowed: true, country, region, reason: null };
}

/** Retail 30-day weighted volume threshold for taker rebates (USD) */
export const POLYMARKET_RETAIL_REBATE_THRESHOLD_USD = 200_000;

/** Default NullClear Builder Fee attribution rate (0.40% = 40 bps) */
export const DEFAULT_NULLCLEAR_BUILDER_FEE_PCT = 0.004;

export const ZERO_BYTES32 =
  "0x0000000000000000000000000000000000000000000000000000000000000000" as const;

/**
 * Normalize free-form Gamma API category/tag strings into a canonical Nov 20, 2026 PolymarketCategory.
 * Distinguishes 5%-rate categories (crypto_short, elections, sports, finance, tech, combos)
 * from 1%-rate categories (politics, crypto, economics, culture, weather, mentions, other)
 * and 0%-rate Geopolitics.
 */
export function normalizePolymarketCategory(raw?: string | null): PolymarketCategory {
  if (!raw) return "other";
  const s = raw.trim().toLowerCase();
  if (s === "crypto_short") return "crypto_short";
  if (s === "elections") return "elections";
  if (s === "combos") return "combos";
  if (
    s.includes("geopolit") ||
    s.includes("war") ||
    s.includes("foreign policy") ||
    s.includes("international") ||
    s.includes("conflict") ||
    s.includes("ceasefire") ||
    s.includes("treaty") ||
    s.includes("nato")
  ) {
    return "geopolitics";
  }
  if (s.includes("combo") || s.includes("parlay") || s.includes("multi-leg")) {
    return "combos";
  }
  if (
    /(^|\b)(5m|15m|5-min|15-min|5 min|15 min|up or down|hourly|1h)(\b|$)/i.test(s) ||
    (s.includes("crypto") && (s.includes("short") || s.includes("scalp")))
  ) {
    return "crypto_short";
  }
  if (
    s.includes("crypto") ||
    s.includes("bitcoin") ||
    s.includes("btc") ||
    s.includes("ethereum") ||
    s.includes("eth") ||
    s.includes("solana") ||
    s.includes("sol") ||
    s.includes("defi") ||
    s.includes("token") ||
    s.includes("memecoin")
  ) {
    return "crypto";
  }
  if (
    s.includes("econom") ||
    s.includes("fed") ||
    s.includes("cpi") ||
    s.includes("inflation") ||
    s.includes("gdp") ||
    s.includes("recession") ||
    s.includes("macro") ||
    s.includes("tariff")
  ) {
    return "economics";
  }
  if (
    s.includes("election") ||
    s.includes("midterm") ||
    s.includes("primary") ||
    s.includes("presidential") ||
    s.includes("governor race") ||
    s.includes("senate race")
  ) {
    return "elections";
  }
  if (
    s.includes("politic") ||
    s.includes("senate") ||
    s.includes("congress") ||
    s.includes("president") ||
    s.includes("white house") ||
    s.includes("vote")
  ) {
    return "politics";
  }
  if (
    s.includes("sport") ||
    s.includes("nba") ||
    s.includes("nfl") ||
    s.includes("mlb") ||
    s.includes("nhl") ||
    s.includes("soccer") ||
    s.includes("football") ||
    s.includes("ufc") ||
    s.includes("tennis") ||
    s.includes("f1") ||
    s.includes("premier league")
  ) {
    return "sports";
  }
  if (
    s.includes("financ") ||
    s.includes("stock") ||
    s.includes("earnings") ||
    s.includes("s&p") ||
    s.includes("nasdaq") ||
    s.includes("ipo") ||
    s.includes("equit") ||
    s.includes("treasury")
  ) {
    return "finance";
  }
  if (
    s.includes("tech") ||
    s.includes("ai") ||
    s.includes("openai") ||
    s.includes("apple") ||
    s.includes("nvidia") ||
    s.includes("software") ||
    s.includes("spacex")
  ) {
    return "tech";
  }
  if (s.includes("mention") || s.includes("tweet") || s.includes("say")) {
    return "mentions";
  }
  if (
    s.includes("weather") ||
    s.includes("temperature") ||
    s.includes("hurricane") ||
    s.includes("climate") ||
    s.includes("rain") ||
    s.includes("snow")
  ) {
    return "weather";
  }
  if (
    s.includes("cultur") ||
    s.includes("pop") ||
    s.includes("music") ||
    s.includes("movie") ||
    s.includes("oscar") ||
    s.includes("grammy") ||
    s.includes("celebrity") ||
    s.includes("entertainment")
  ) {
    return "culture";
  }
  return "other";
}

/**
 * Resolve category taker feeRate, allowing live API feeRate metadata override when provided.
 */
export function getPolymarketCategoryFeeRate(
  category: string | PolymarketCategory,
  liveApiFeeRate?: number | null
): number {
  if (
    typeof liveApiFeeRate === "number" &&
    Number.isFinite(liveApiFeeRate) &&
    liveApiFeeRate >= 0 &&
    liveApiFeeRate <= 0.5
  ) {
    return liveApiFeeRate;
  }
  const normalized = normalizePolymarketCategory(category);
  return POLYMARKET_2026_FEE_RATES[normalized];
}

/**
 * Calculate weighted volume for Polymarket 2026 taker rebate eligibility:
 * weightedVolume = shares * price * (1 - price)
 * Retail (< $200,000 30-day weighted volume) receives 0% taker rebate.
 */
export function calculateWeightedVolume(shares: number, price: number): number {
  if (!Number.isFinite(shares) || shares <= 0) return 0;
  if (!Number.isFinite(price) || price <= 0 || price >= 1) return 0;
  return shares * price * (1 - price);
}

export function getRetailTakerRebateRate(thirtyDayWeightedVolumeUsd: number): number {
  if (!Number.isFinite(thirtyDayWeightedVolumeUsd) || thirtyDayWeightedVolumeUsd < POLYMARKET_RETAIL_REBATE_THRESHOLD_USD) {
    return 0;
  }
  // Above $200k weighted volume, tier rebates start modestly (caller may supply live rebate if known)
  if (thirtyDayWeightedVolumeUsd >= 5_000_000) return 0.25;
  if (thirtyDayWeightedVolumeUsd >= 1_000_000) return 0.15;
  return 0.05;
}

export interface PolymarketTakerFeeInput {
  shares?: number;
  orderSizeUsd?: number;
  price: number;
  category: string | PolymarketCategory;
  postOnly?: boolean;
  liveApiFeeRate?: number | null;
  thirtyDayWeightedVolumeUsd?: number;
}

export interface PolymarketTakerFeeResult {
  category: PolymarketCategory;
  feeRate: number;
  price: number;
  shares: number;
  notionalUsd: number;
  weightedVolumeUsd: number;
  rebateRate: number;
  grossFeeUsd: number;
  netFeeUsd: number;
  effectiveFeePct: number;
  isMakerFree: boolean;
}

/**
 * Exact 2026 Polymarket Taker Fee Formula:
 *   takerFeeUsd = shares * feeRate * price * (1 - price)
 * Maker limit orders (`postOnly: true`) pay $0.00 fee.
 */
export function calculatePolymarketTakerFee(
  input: PolymarketTakerFeeInput
): PolymarketTakerFeeResult {
  const category = normalizePolymarketCategory(input.category);
  const clampedPrice = Math.min(0.9999, Math.max(0.0001, Number(input.price)));
  const feeRate = getPolymarketCategoryFeeRate(category, input.liveApiFeeRate);

  const shares =
    typeof input.shares === "number" && Number.isFinite(input.shares) && input.shares > 0
      ? input.shares
      : typeof input.orderSizeUsd === "number" && Number.isFinite(input.orderSizeUsd) && input.orderSizeUsd > 0
        ? input.orderSizeUsd / clampedPrice
        : 0;

  const notionalUsd = shares * clampedPrice;
  const weightedVolumeUsd = calculateWeightedVolume(shares, clampedPrice);
  const isMakerFree = Boolean(input.postOnly);
  const rebateRate = getRetailTakerRebateRate(input.thirtyDayWeightedVolumeUsd ?? 0);

  const grossFeeUsd = isMakerFree ? 0 : shares * feeRate * clampedPrice * (1 - clampedPrice);
  const netFeeUsd = grossFeeUsd * (1 - rebateRate);
  const effectiveFeePct = notionalUsd > 0 ? (netFeeUsd / notionalUsd) * 100 : 0;

  return {
    category,
    feeRate,
    price: clampedPrice,
    shares,
    notionalUsd,
    weightedVolumeUsd,
    rebateRate,
    grossFeeUsd,
    netFeeUsd,
    effectiveFeePct,
    isMakerFree
  };
}

/**
 * Floor a limit order price to the market's exact tick size (e.g. 0.01, 0.005, 0.0025, 0.001).
 * NEVER rounds to 2 decimals blindly; uses scaled integer arithmetic to avoid IEEE-754 drift.
 */
export function floorToTickSize(price: number, tickSize: number | string): number {
  const tickNum = typeof tickSize === "string" ? Number(tickSize) : tickSize;
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (!Number.isFinite(tickNum) || tickNum <= 0) {
    throw new Error(`Invalid tickSize: ${tickSize}`);
  }

  // Determine exact decimal precision of tickSize (e.g. 0.0025 -> 4 decimals, scale 10_000)
  const tickStr = tickNum.toFixed(8).replace(/0+$/, "");
  const dotIdx = tickStr.indexOf(".");
  const decimals = dotIdx === -1 ? 0 : tickStr.length - dotIdx - 1;
  const scale = Math.pow(10, Math.max(decimals, 6));

  const tickScaled = Math.round(tickNum * scale);
  // Add tiny epsilon (1e-9 of a tick) to neutralize IEEE-754 representation artifacts like 0.0075 * 1e6 = 7499.999999999999
  const priceScaled = Math.floor(price * scale + 1e-6);
  const flooredTicks = Math.floor(priceScaled / tickScaled);
  const floored = (flooredTicks * tickScaled) / scale;

  // Preserve exact decimal precision of the tick size
  const clamped = Math.max(tickNum, Math.min(1 - tickNum, floored));
  return Number(clamped.toFixed(Math.max(decimals, 2)));
}

/**
 * Support BOTH Protocol V2 `positionIds` and legacy CTF `clobTokenIds`.
 * Abstracts them into canonical `assetId` strings.
 */
export interface PolymarketMarketAssetSource {
  positionIds?: string[] | string | null;
  position_ids?: string[] | string | null;
  clobTokenIds?: string[] | string | null;
  clob_token_ids?: string[] | string | null;
  assetId?: string | null;
  asset_id?: string | null;
  token_id?: string | null;
  tokenId?: string | null;
}

function parseIdArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((v) => String(v).trim()).filter(Boolean);
        }
      } catch {
        // fall through
      }
    }
    return [trimmed];
  }
  return [];
}

export function resolvePolymarketAssetIds(source: PolymarketMarketAssetSource): {
  assetIds: string[];
  protocolVersion: "v2_position_ids" | "legacy_ctf_clob_token_ids" | "single_asset";
} {
  const v2 = parseIdArray(source.positionIds ?? source.position_ids);
  if (v2.length > 0) {
    return { assetIds: v2, protocolVersion: "v2_position_ids" };
  }
  const legacy = parseIdArray(source.clobTokenIds ?? source.clob_token_ids);
  if (legacy.length > 0) {
    return { assetIds: legacy, protocolVersion: "legacy_ctf_clob_token_ids" };
  }
  const single = String(
    source.assetId ?? source.asset_id ?? source.token_id ?? source.tokenId ?? ""
  ).trim();
  if (single) {
    return { assetIds: [single], protocolVersion: "single_asset" };
  }
  return { assetIds: [], protocolVersion: "v2_position_ids" };
}

/**
 * Validate and normalize NULLCLEAR_BUILDER_CODE into a 32-byte hex `bytes32` string
 * for CLOB V2 order struct attribution.
 */
export function normalizeBuilderCodeBytes32(raw?: string | null): `0x${string}` {
  if (!raw || !raw.trim()) return ZERO_BYTES32;
  const trimmed = raw.trim();
  if (/^0x[a-fA-F0-9]{64}$/.test(trimmed)) {
    return trimmed.toLowerCase() as `0x${string}`;
  }
  // If an ASCII builder slug was supplied (e.g., "NULLCLEAR_V2"), right-pad UTF-8 bytes to 32 bytes
  const bytes = new TextEncoder().encode(trimmed.slice(0, 32));
  let hex = "0x";
  for (let i = 0; i < 32; i++) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return hex as `0x${string}`;
}

/**
 * CLOB V2 Order Struct (late-2026 specification).
 * Strictly omits deprecated V1 fields (`feeRateBps`, `nonce`, `taker`).
 * Uniqueness uses millisecond `timestamp`; builder attribution lives inside `builder` (bytes32).
 */
export interface ClobV2OrderStruct {
  maker: `0x${string}`;
  signer: `0x${string}`;
  assetId: string;
  side: "BUY" | "SELL";
  price: number;
  size: number;
  collateral: typeof POLYMARKET_COLLATERAL;
  chainId: typeof POLYMARKET_CHAIN_ID;
  signatureType: 0 | 1 | 2 | 3;
  postOnly: boolean;
  timestamp: number; // Millisecond timestamp for V2 uniqueness
  expiration: number; // Unix seconds (0 = GTC)
  builder: `0x${string}`; // bytes32 NULLCLEAR_BUILDER_CODE
}

export function buildClobV2OrderStruct(params: {
  maker: `0x${string}`;
  signer?: `0x${string}`;
  assetId: string;
  side: "BUY" | "SELL";
  rawPrice: number;
  tickSize: number | string;
  sizeUsd: number;
  postOnly?: boolean;
  signatureType?: 0 | 1 | 2 | 3;
  expirationSec?: number;
  builderCode?: string | null;
  nowMs?: number;
}): ClobV2OrderStruct {
  const flooredPrice = floorToTickSize(params.rawPrice, params.tickSize);
  const shares = flooredPrice > 0 ? Number((params.sizeUsd / flooredPrice).toFixed(4)) : 0;
  return {
    maker: params.maker,
    signer: params.signer ?? params.maker,
    assetId: params.assetId,
    side: params.side,
    price: flooredPrice,
    size: shares,
    collateral: POLYMARKET_COLLATERAL,
    chainId: POLYMARKET_CHAIN_ID,
    signatureType: params.signatureType ?? POLYMARKET_SIGNATURE_TYPES.EOA,
    postOnly: Boolean(params.postOnly),
    timestamp: params.nowMs ?? Date.now(),
    expiration: params.expirationSec ?? 0,
    builder: normalizeBuilderCodeBytes32(params.builderCode)
  };
}

// ============================================================================
// Copy-Tax Calculator & Side-by-Side Comparison
// ============================================================================

export interface CopyTaxCalculatorInput {
  category: string | PolymarketCategory;
  entryPrice: number;
  orderSizeUsd: number;
  orderType: "taker" | "maker";
  slippageCents: number; // e.g., 1.0 = $0.01 adverse move
  competitorBotFeePct?: number; // e.g., 1.0 = 1% (0.01)
  nullclearBuilderFeePct?: number; // e.g., 0.40 = 0.40% (0.004)
  liveApiFeeRate?: number | null;
}

export interface CopyTaxScenarioBreakdown {
  mode: "taker_copy" | "maker_guarded_limit";
  executionPrice: number;
  shares: number;
  polymarketFeeUsd: number;
  polymarketFeePct: number;
  slippageCostUsd: number;
  slippagePct: number;
  platformFeeUsd: number;
  platformFeePct: number;
  entryCopyTaxUsd: number;
  entryCopyTaxPct: number;
  roundTripCopyTaxUsd: number;
  roundTripCopyTaxPct: number;
  breakevenWinRatePct: number;
  requiredEdgePct: number;
}

export interface CopyTaxCalculatorResult {
  category: PolymarketCategory;
  feeRate: number;
  entryPrice: number;
  orderSizeUsd: number;
  selected: CopyTaxScenarioBreakdown;
  takerComparison: CopyTaxScenarioBreakdown;
  makerComparison: CopyTaxScenarioBreakdown;
  savingsUsdPerTrade: number;
  savingsPctPoints: number;
  competitorVsNullclearDiffUsd: number;
}

function buildScenarioBreakdown(params: {
  mode: "taker_copy" | "maker_guarded_limit";
  category: PolymarketCategory;
  entryPrice: number;
  orderSizeUsd: number;
  slippageCents: number;
  platformFeePct: number; // percentage e.g. 0.40 for 0.40%
  liveApiFeeRate?: number | null;
}): CopyTaxScenarioBreakdown {
  const isMaker = params.mode === "maker_guarded_limit";
  const slipDollars = isMaker ? 0 : Math.max(0, params.slippageCents) / 100;
  const executionPrice = Math.min(0.99, Math.max(0.01, params.entryPrice + slipDollars));
  const shares = params.orderSizeUsd / executionPrice;

  const fee = calculatePolymarketTakerFee({
    shares,
    price: executionPrice,
    category: params.category,
    postOnly: isMaker,
    liveApiFeeRate: params.liveApiFeeRate
  });

  // Slippage cost relative to whale's entry price
  const slippageCostUsd = isMaker
    ? 0
    : Math.max(0, (executionPrice - params.entryPrice) * shares);
  const slippagePct = params.orderSizeUsd > 0 ? (slippageCostUsd / params.orderSizeUsd) * 100 : 0;

  const platformFeeUsd = params.orderSizeUsd * (Math.max(0, params.platformFeePct) / 100);
  const entryCopyTaxUsd = fee.netFeeUsd + slippageCostUsd + platformFeeUsd;
  const entryCopyTaxPct = params.orderSizeUsd > 0 ? (entryCopyTaxUsd / params.orderSizeUsd) * 100 : 0;

  // Round-trip estimate (entry + exit at symmetric spread/fee if closing before resolution)
  const roundTripCopyTaxUsd = entryCopyTaxUsd * 2;
  const roundTripCopyTaxPct = entryCopyTaxPct * 2;

  // Breakeven win rate on binary $1.00 payoff: need p_win * $1.00 >= effectiveCostPerShare
  const effectiveCostPerShare =
    shares > 0 ? (params.orderSizeUsd + entryCopyTaxUsd) / shares : executionPrice;
  const breakevenWinRatePct = Math.min(99.9, effectiveCostPerShare * 100);
  const requiredEdgePct = Math.max(0, breakevenWinRatePct - params.entryPrice * 100);

  return {
    mode: params.mode,
    executionPrice: Number(executionPrice.toFixed(4)),
    shares: Number(shares.toFixed(4)),
    polymarketFeeUsd: Number(fee.netFeeUsd.toFixed(4)),
    polymarketFeePct: Number(fee.effectiveFeePct.toFixed(3)),
    slippageCostUsd: Number(slippageCostUsd.toFixed(4)),
    slippagePct: Number(slippagePct.toFixed(3)),
    platformFeeUsd: Number(platformFeeUsd.toFixed(4)),
    platformFeePct: Number(params.platformFeePct.toFixed(3)),
    entryCopyTaxUsd: Number(entryCopyTaxUsd.toFixed(4)),
    entryCopyTaxPct: Number(entryCopyTaxPct.toFixed(3)),
    roundTripCopyTaxUsd: Number(roundTripCopyTaxUsd.toFixed(4)),
    roundTripCopyTaxPct: Number(roundTripCopyTaxPct.toFixed(3)),
    breakevenWinRatePct: Number(breakevenWinRatePct.toFixed(2)),
    requiredEdgePct: Number(requiredEdgePct.toFixed(2))
  };
}

export function calculateCopyTaxComparison(input: CopyTaxCalculatorInput): CopyTaxCalculatorResult {
  const category = normalizePolymarketCategory(input.category);
  const feeRate = getPolymarketCategoryFeeRate(category, input.liveApiFeeRate);
  const entryPrice = Math.min(0.99, Math.max(0.01, Number(input.entryPrice)));
  const orderSizeUsd = Math.max(1, Number(input.orderSizeUsd));
  const competitorBotFeePct = input.competitorBotFeePct ?? 1.0; // 1.0% typical custodial bot
  const nullclearBuilderFeePct = input.nullclearBuilderFeePct ?? 0.4; // 0.40%

  const takerComparison = buildScenarioBreakdown({
    mode: "taker_copy",
    category,
    entryPrice,
    orderSizeUsd,
    slippageCents: input.slippageCents,
    platformFeePct: competitorBotFeePct,
    liveApiFeeRate: input.liveApiFeeRate
  });

  const makerComparison = buildScenarioBreakdown({
    mode: "maker_guarded_limit",
    category,
    entryPrice,
    orderSizeUsd,
    slippageCents: 0,
    platformFeePct: nullclearBuilderFeePct,
    liveApiFeeRate: input.liveApiFeeRate
  });

  const selected = input.orderType === "maker" ? makerComparison : takerComparison;
  const savingsUsdPerTrade = Number(
    Math.max(0, takerComparison.entryCopyTaxUsd - makerComparison.entryCopyTaxUsd).toFixed(4)
  );
  const savingsPctPoints = Number(
    Math.max(0, takerComparison.entryCopyTaxPct - makerComparison.entryCopyTaxPct).toFixed(3)
  );
  const competitorVsNullclearDiffUsd = Number(
    ((orderSizeUsd * Math.max(0, competitorBotFeePct - nullclearBuilderFeePct)) / 100).toFixed(4)
  );

  return {
    category,
    feeRate,
    entryPrice,
    orderSizeUsd,
    selected,
    takerComparison,
    makerComparison,
    savingsUsdPerTrade,
    savingsPctPoints,
    competitorVsNullclearDiffUsd
  };
}

// ============================================================================
// Deterministic Whale Copy-Tax Simulation Engine & Copyability Grading (A-F)
// ============================================================================

export type CopyabilityGrade = "A" | "B" | "C" | "D" | "F";

export interface WhaleTradeSample {
  id: string;
  assetId: string;
  marketTitle: string;
  category: PolymarketCategory;
  side: "BUY" | "SELL";
  price: number;
  sizeShares: number;
  notionalUsd: number;
  timestampMs: number;
  outcome?: string;
  bookDepthUsd?: number | null;
  liveAsk?: number | null;
  realizedPnlUsd?: number | null;
  isShortTermCrypto?: boolean;
}

export interface WhaleSlippageScenario {
  slippageCents: number;
  simulatedCopierPnlUsd: number;
  totalTakerFeesUsd: number;
  totalSlippageCostUsd: number;
  totalDragUsd: number;
  dragPctOfVolume: number;
  roiPct: number;
}

export interface WhaleCategoryBreakdown {
  category: PolymarketCategory;
  feeRate: number;
  tradeCount: number;
  volumeUsd: number;
  shareOfVolumePct: number;
  estimatedFeeDragUsd: number;
}

export type WhaleArchetype =
  | "DIRECTIONAL_ALPHA"
  | "NEGRISK_ARBER"
  | "MARKET_MAKER"
  | "SPORTS_PROP_SCALPER"
  | "BOND_FARMER";

export interface WhaleActivityProfile {
  totalEvents: number;
  conversionCount: number;
  mergeCount: number;
  splitCount?: number;
  takerRebateCount?: number;
  livePropTradeCount?: number;
  tradeCount?: number;
}

export interface WhaleRedFlag {
  code:
    | "SHORT_TERM_CRYPTO_SPAM"
    | "PEAK_FEE_ZONE_CONCENTRATION"
    | "THIN_BOOK_FILLS"
    | "HFT_SCALPING_UNCOPYABLE"
    | "MARKET_MAKER_SYMMETRY"
    | "NEGATIVE_COPIER_EV"
    | "NEGRISK_CONVERSION_ARBER"
    | "LIVE_SPORTS_PROP_FARMER"
    | "BOND_FARMING_LOW_UPSIDE";
  severity: "HIGH" | "MEDIUM";
  title: string;
  detail: string;
}

export interface WhaleAuditReport {
  address: string;
  displayName?: string;
  auditedAt: number;
  tradeCount: number;
  logicalOrderCount: number;
  totalVolumeUsd: number;
  naivePnlUsd: number;
  naiveRoiPct: number;
  scenarios: {
    slip05: WhaleSlippageScenario;
    slip10: WhaleSlippageScenario;
    slip20: WhaleSlippageScenario;
  };
  /** Conservative passive-limit PnL estimate midpoint after adverse-selection & partial-fill haircut */
  makerSimulatedPnlUsd: number;
  makerSimulatedPnlLowUsd: number;
  makerSimulatedPnlHighUsd: number;
  makerFillCaptureRatio: number;
  makerCaveat: string;
  avgEntryPrice: number;
  /** Average minutes between distinct consolidated order episodes (split child fills merged) */
  avgHoldMinutes: number;
  cryptoSharePct: number;
  geopoliticsSharePct: number;
  peakFeeZoneSharePct: number;
  /** Extended-period resolved position win rate (CLOSED + REDEEMABLE) when available */
  resolvedWinRatePct?: number | null;
  resolvedSampleCount?: number;
  resolvedSpanDays?: number | null;
  /** Subtle score nudge (-6..+6) applied when >= 10 resolved positions exist */
  winRateScoreNudge?: number;
  /** Classified behavioral archetype so copiers only follow genuine DIRECTIONAL_ALPHA whales */
  whaleArchetype?: WhaleArchetype;
  arbActivityRatioPct?: number;
  livePropSharePct?: number;
  copyabilityGrade: CopyabilityGrade;
  copyabilityScore: number; // 0..100
  gradeSummary: string;
  redFlags: WhaleRedFlag[];
  categoryBreakdown: WhaleCategoryBreakdown[];
  recentTrades: WhaleTradeSample[];
  rateLimitWarning?: string | null;
}

export function simulateWhaleCopyability(params: {
  address: string;
  displayName?: string;
  trades: WhaleTradeSample[];
  reportedPnlUsd?: number | null;
  reportedVolumeUsd?: number | null;
  resolvedWins?: number | null;
  resolvedLosses?: number | null;
  resolvedSpanDays?: number | null;
  activityProfile?: WhaleActivityProfile | null;
  rateLimitWarning?: string | null;
}): WhaleAuditReport {
  const trades = params.trades || [];
  const sampledVolumeUsd = trades.reduce((acc, t) => acc + Math.max(0, t.notionalUsd), 0);
  const totalVolumeUsd =
    typeof params.reportedVolumeUsd === "number" &&
    Number.isFinite(params.reportedVolumeUsd) &&
    params.reportedVolumeUsd > sampledVolumeUsd
      ? params.reportedVolumeUsd
      : sampledVolumeUsd;
  const volumeScale =
    sampledVolumeUsd > 0 && totalVolumeUsd > sampledVolumeUsd
      ? totalVolumeUsd / sampledVolumeUsd
      : 1;

  // Estimate naive PnL from explicit reportedPnlUsd or trade-level realizedPnlUsd
  const tradePnlSum = trades.reduce((acc, t) => acc + (Number(t.realizedPnlUsd) || 0), 0);
  const naivePnlUsd =
    typeof params.reportedPnlUsd === "number" && Number.isFinite(params.reportedPnlUsd)
      ? params.reportedPnlUsd
      : tradePnlSum;
  const naiveRoiPct = totalVolumeUsd > 0 ? (naivePnlUsd / totalVolumeUsd) * 100 : 0;

  // Category aggregation & normalized trade classification
  const catMap = new Map<
    PolymarketCategory,
    { count: number; volumeUsd: number; feeDragUsd: number }
  >();
  let weightedPriceSum = 0;
  let peakFeeZoneVolume = 0;
  let shortTermCryptoCount = 0;
  let thinBookCount = 0;

  const resolveTradeCategory = (t: WhaleTradeSample): PolymarketCategory => {
    const lowerTitle = (t.marketTitle || "").toLowerCase();
    if (
      t.isShortTermCrypto ||
      ((t.category === "crypto" || t.category === "crypto_short") &&
        /(5m|15m|5-min|15-min|5 min|15 min|up or down|hourly|1h)/i.test(lowerTitle))
    ) {
      return "crypto_short";
    }
    return normalizePolymarketCategory(t.category);
  };

  for (const t of trades) {
    const cat = resolveTradeCategory(t);
    const fee = calculatePolymarketTakerFee({
      shares: t.sizeShares,
      price: t.price,
      category: cat,
      postOnly: false
    });
    const prev = catMap.get(cat) ?? { count: 0, volumeUsd: 0, feeDragUsd: 0 };
    prev.count += 1;
    prev.volumeUsd += t.notionalUsd;
    prev.feeDragUsd += fee.netFeeUsd;
    catMap.set(cat, prev);

    weightedPriceSum += t.price * t.notionalUsd;
    if (t.price >= 0.35 && t.price <= 0.65) {
      peakFeeZoneVolume += t.notionalUsd;
    }
    if (cat === "crypto_short") {
      shortTermCryptoCount += 1;
    }
    if (
      typeof t.bookDepthUsd === "number" &&
      t.bookDepthUsd > 0 &&
      t.bookDepthUsd < Math.max(2500, t.notionalUsd * 1.5)
    ) {
      thinBookCount += 1;
    }
  }

  const avgEntryPrice = sampledVolumeUsd > 0 ? weightedPriceSum / sampledVolumeUsd : 0.5;
  const peakFeeZoneSharePct = sampledVolumeUsd > 0 ? (peakFeeZoneVolume / sampledVolumeUsd) * 100 : 0;
  const cryptoVol = (catMap.get("crypto")?.volumeUsd ?? 0) + (catMap.get("crypto_short")?.volumeUsd ?? 0);
  const shortCryptoVol = catMap.get("crypto_short")?.volumeUsd ?? 0;
  const geoVol = catMap.get("geopolitics")?.volumeUsd ?? 0;
  const cryptoSharePct = sampledVolumeUsd > 0 ? (cryptoVol / sampledVolumeUsd) * 100 : 0;
  const shortCryptoSharePct = sampledVolumeUsd > 0 ? (shortCryptoVol / sampledVolumeUsd) * 100 : 0;
  const geopoliticsSharePct = sampledVolumeUsd > 0 ? (geoVol / sampledVolumeUsd) * 100 : 0;

  // Consolidate split child fills (same assetId + same side within 5 min) into logical order episodes
  // so conviction whales slicing a large bet into multiple fills are NOT falsely flagged as HFT scalpers.
  const sortedTrades = [...trades]
    .filter((t) => Number.isFinite(t.timestampMs) && t.timestampMs > 0)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const CHILD_FILL_MERGE_MS = 5 * 60_000;
  const episodes: Array<{ assetId: string; side: "BUY" | "SELL"; startMs: number; endMs: number }> = [];
  for (const t of sortedTrades) {
    const matching = [...episodes]
      .reverse()
      .find(
        (ep) =>
          ep.assetId === t.assetId &&
          ep.side === t.side &&
          t.timestampMs - ep.endMs <= CHILD_FILL_MERGE_MS
      );
    if (matching) {
      matching.endMs = Math.max(matching.endMs, t.timestampMs);
    } else {
      episodes.push({
        assetId: t.assetId,
        side: t.side,
        startMs: t.timestampMs,
        endMs: t.timestampMs
      });
    }
  }

  const logicalOrderCount = episodes.length || trades.length;

  // Measure average spacing between distinct consolidated order episodes
  let avgHoldMinutes = 120;
  if (episodes.length >= 2) {
    const spanMin = (episodes[episodes.length - 1].startMs - episodes[0].startMs) / 60_000;
    avgHoldMinutes = Math.max(0.5, spanMin / (episodes.length - 1));
  }

  // Detect dual-sided rapid flipping (market-making / spread-farming symmetry within 15 min)
  const MM_FLIP_WINDOW_MS = 15 * 60_000;
  const assetSides = new Map<string, { buys: number[]; sells: number[] }>();
  for (const ep of episodes) {
    const entry = assetSides.get(ep.assetId) ?? { buys: [], sells: [] };
    if (ep.side === "BUY") entry.buys.push(ep.startMs);
    else entry.sells.push(ep.startMs);
    assetSides.set(ep.assetId, entry);
  }
  let rapidTwoSidedAssets = 0;
  for (const sides of assetSides.values()) {
    if (sides.buys.length > 0 && sides.sells.length > 0) {
      const hasRapidFlip = sides.buys.some((b) =>
        sides.sells.some((s) => Math.abs(b - s) <= MM_FLIP_WINDOW_MS)
      );
      if (hasRapidFlip) rapidTwoSidedAssets += 1;
    }
  }
  const rapidTwoSidedRatio = assetSides.size > 0 ? rapidTwoSidedAssets / assetSides.size : 0;

  const runScenario = (slippageCents: number): WhaleSlippageScenario => {
    const slipDollars = slippageCents / 100;
    let totalTakerFeesUsd = 0;
    let totalSlippageCostUsd = 0;

    for (const t of trades) {
      const cat = resolveTradeCategory(t);
      const adversePrice =
        t.side === "BUY"
          ? Math.min(0.99, t.price + slipDollars)
          : Math.max(0.01, t.price - slipDollars);
      const fee = calculatePolymarketTakerFee({
        shares: t.sizeShares,
        price: adversePrice,
        category: cat,
        postOnly: false
      });
      totalTakerFeesUsd += fee.netFeeUsd;
      totalSlippageCostUsd += t.sizeShares * slipDollars;
    }

    const totalTakerFeesScaled = totalTakerFeesUsd * volumeScale;
    const totalSlippageScaled = totalSlippageCostUsd * volumeScale;
    const totalDragUsd = totalTakerFeesScaled + totalSlippageScaled;
    const simulatedCopierPnlUsd = naivePnlUsd - totalDragUsd;
    const dragPctOfVolume = totalVolumeUsd > 0 ? (totalDragUsd / totalVolumeUsd) * 100 : 0;
    const roiPct = totalVolumeUsd > 0 ? (simulatedCopierPnlUsd / totalVolumeUsd) * 100 : 0;

    return {
      slippageCents,
      simulatedCopierPnlUsd: Number(simulatedCopierPnlUsd.toFixed(2)),
      totalTakerFeesUsd: Number(totalTakerFeesScaled.toFixed(2)),
      totalSlippageCostUsd: Number(totalSlippageScaled.toFixed(2)),
      totalDragUsd: Number(totalDragUsd.toFixed(2)),
      dragPctOfVolume: Number(dragPctOfVolume.toFixed(2)),
      roiPct: Number(roiPct.toFixed(2))
    };
  };

  const slip05 = runScenario(0.5);
  const slip10 = runScenario(1.0);
  const slip20 = runScenario(2.0);

  // Red flags
  const redFlags: WhaleRedFlag[] = [];
  const shortCryptoRatio = trades.length > 0 ? shortTermCryptoCount / trades.length : 0;
  if (shortCryptoRatio >= 0.25 || shortCryptoSharePct >= 40) {
    redFlags.push({
      code: "SHORT_TERM_CRYPTO_SPAM",
      severity: "HIGH",
      title: "High-Fee 5m/15m Short-Term Crypto Concentration",
      detail: `${shortCryptoSharePct.toFixed(1)}% of volume is in short-interval crypto (Nov 2026 5.0% feeRate, up to 2.5% of spend at 50¢) with ${shortTermCryptoCount} fills. Retail taker copying gets destroyed by fee + latency drag.`
    });
  }
  if (peakFeeZoneSharePct >= 55 && shortCryptoSharePct + (100 - geopoliticsSharePct) * 0.5 > 35) {
    redFlags.push({
      code: "PEAK_FEE_ZONE_CONCENTRATION",
      severity: "MEDIUM",
      title: "Peak-Fee Probability Zone (35¢–65¢)",
      detail: `${peakFeeZoneSharePct.toFixed(1)}% of volume enters near $0.50 where p*(1-p) maximizes Polymarket's Nov 2026 taker fee curve.`
    });
  }
  if (trades.length > 0 && thinBookCount / trades.length >= 0.25) {
    redFlags.push({
      code: "THIN_BOOK_FILLS",
      severity: "MEDIUM",
      title: "Thin Order Book Depth",
      detail: `${thinBookCount} of ${trades.length} sampled fills occurred on shallow CLOB books where copiers suffer 1.5¢–3.0¢ immediate slippage.`
    });
  }
  if (logicalOrderCount >= 6 && avgHoldMinutes < 15) {
    redFlags.push({
      code: "HFT_SCALPING_UNCOPYABLE",
      severity: "HIGH",
      title: "High-Frequency Scalping Pattern (<15m Episodes)",
      detail: `Average spacing of ${avgHoldMinutes.toFixed(1)} min across ${logicalOrderCount} consolidated order episodes indicates latency-sensitive scalping that retail copiers cannot mirror profitably.`
    });
  }
  if (logicalOrderCount >= 4 && rapidTwoSidedRatio >= 0.2) {
    redFlags.push({
      code: "MARKET_MAKER_SYMMETRY",
      severity: "HIGH",
      title: "Two-Sided Market-Making / Spread Farming Detected",
      detail: `Wallet bought and sold the same contract within 15 minutes on ${rapidTwoSidedAssets} of ${assetSides.size} markets. Market makers pay $0 fees and earn rebates — retail copiers become exit liquidity.`
    });
  }
  if (slip10.simulatedCopierPnlUsd <= 0) {
    redFlags.push({
      code: "NEGATIVE_COPIER_EV",
      severity: "HIGH",
      title: "Negative Expected Value After 1.0¢ Copy-Tax",
      detail: `Reported PnL ($${naivePnlUsd.toLocaleString()}) flips to $${slip10.simulatedCopierPnlUsd.toLocaleString()} after Nov 2026 taker fees ($${slip10.totalTakerFeesUsd}) + 1.0¢ fill delay ($${slip10.totalSlippageCostUsd}).`
    });
  }

  // Behavioral archetype & smart-contract arber detection (prevents copying NegRisk CONVERSION/MERGE bots!)
  const act = params.activityProfile;
  const totalActEvents = Math.max(0, Number(act?.totalEvents || 0));
  const convCount = Math.max(0, Number(act?.conversionCount || 0));
  const mergeCount = Math.max(0, Number(act?.mergeCount || 0));
  const splitCount = Math.max(0, Number(act?.splitCount || 0));
  const arbEvents = convCount + mergeCount + splitCount;
  const arbActivityRatioPct =
    totalActEvents > 0 ? Number(((arbEvents / totalActEvents) * 100).toFixed(1)) : 0;

  const isNegRiskArber =
    totalActEvents >= 10 && (convCount >= 3 || arbActivityRatioPct >= 15);
  if (isNegRiskArber) {
    redFlags.push({
      code: "NEGRISK_CONVERSION_ARBER",
      severity: "HIGH",
      title: "Smart-Contract NegRisk Conversion / Merge Arbitrageur",
      detail: `${convCount} CONVERSION + ${mergeCount} MERGE calls across last ${totalActEvents} on-chain events (${arbActivityRatioPct}%). Wallet exits multi-outcome baskets on-chain in seconds — copiers taking single legs get stranded with directional exposure.`
    });
  }

  const livePropRegex =
    /(?:^|\b)(?:spread\s*:|o\/u\b|over\/under\b|1st half\b|2nd half\b|1st quarter\b|2nd quarter\b|set \d+|game \d+|map \d+|handicap\b)/i;
  const tradeLiveProps = trades.filter((t) => livePropRegex.test(t.marketTitle || "")).length;
  const actLiveProps = Math.max(0, Number(act?.livePropTradeCount || 0));
  const actTradeDenom = Math.max(0, Number(act?.tradeCount || 0));
  const livePropSharePct =
    actTradeDenom >= 10
      ? Number(((actLiveProps / actTradeDenom) * 100).toFixed(1))
      : trades.length > 0
        ? Number(((tradeLiveProps / trades.length) * 100).toFixed(1))
        : 0;
  const hasRebateEdge = Number(act?.takerRebateCount || 0) > 0;
  const isSportsPropFarmer = livePropSharePct >= 35 || (livePropSharePct >= 20 && hasRebateEdge);
  if (isSportsPropFarmer) {
    redFlags.push({
      code: "LIVE_SPORTS_PROP_FARMER",
      severity: "MEDIUM",
      title: "Live Sports Props / Institutional Rebate Farming",
      detail: `${livePropSharePct.toFixed(0)}% of trades are live in-game spreads, O/U totals, or esports map props${hasRebateEdge ? " backed by institutional TAKER_REBATE payouts" : ""}. Retail copiers pay 2.5% peak-zone fees without rebates.`
    });
  }

  const highProbTrades = trades.filter((t) => t.price >= 0.92).length;
  const isBondFarmer = trades.length >= 8 && highProbTrades / trades.length >= 0.7;
  if (isBondFarmer) {
    redFlags.push({
      code: "BOND_FARMING_LOW_UPSIDE",
      severity: "MEDIUM",
      title: "92¢+ Bond Farming (Low Copyable Upside)",
      detail: `${Math.round((highProbTrades / trades.length) * 100)}% of sampled entries are at 92¢+ where 1¢ copy slippage wipes out most of the remaining upside.`
    });
  }

  const whaleArchetype: WhaleArchetype = isNegRiskArber
    ? "NEGRISK_ARBER"
    : logicalOrderCount >= 4 && rapidTwoSidedRatio >= 0.2
      ? "MARKET_MAKER"
      : isSportsPropFarmer
        ? "SPORTS_PROP_SCALPER"
        : isBondFarmer
          ? "BOND_FARMER"
          : "DIRECTIONAL_ALPHA";

  // Honest Passive Limit Model (explicitly accounts for partial fills & adverse selection — never naive * 0.92)
  const isFastOrToxic =
    isNegRiskArber ||
    shortCryptoRatio >= 0.25 ||
    (logicalOrderCount >= 6 && avgHoldMinutes < 15) ||
    (logicalOrderCount >= 4 && rapidTwoSidedRatio >= 0.2);
  const lowCapture = isFastOrToxic ? 0.2 : 0.45;
  const highCapture = isFastOrToxic ? 0.45 : 0.72;
  const midCapture = Number(((lowCapture + highCapture) / 2).toFixed(2));
  const makerSimulatedPnlLowUsd = Number(
    (naivePnlUsd >= 0 ? naivePnlUsd * lowCapture : naivePnlUsd * 1.05).toFixed(2)
  );
  const makerSimulatedPnlHighUsd = Number(
    (naivePnlUsd >= 0 ? naivePnlUsd * highCapture : naivePnlUsd * 0.95).toFixed(2)
  );
  const makerSimulatedPnlUsd = Number(
    (naivePnlUsd >= 0 ? naivePnlUsd * midCapture : naivePnlUsd).toFixed(2)
  );
  const makerCaveat = isFastOrToxic
    ? "Passive postOnly limits pay $0 fee, but fast/two-sided wallets cause heavy adverse selection (winning trades run away unfilled; retracing losers fill). Estimated 20%–45% realistic capture."
    : "Passive postOnly limits pay $0 fee, but suffer partial fills & adverse selection when sharp whales move the book. Range models 45%–72% fill capture rather than 100% mirror.";

  // Deterministic Copyability Score (C-Score 0..100)
  let score = 50;
  if (slip10.simulatedCopierPnlUsd > 0) {
    score += Math.min(30, Math.max(5, slip10.roiPct * 2.2));
  } else {
    score -= Math.min(40, Math.abs(slip10.roiPct) * 2.5 + 15);
  }
  if (slip20.simulatedCopierPnlUsd > 0) score += 10;
  if (geopoliticsSharePct >= 30) score += 12; // 0% fee category bonus
  if (slip10.dragPctOfVolume < 1.5) score += 8;
  if (slip10.dragPctOfVolume > 4.0) score -= 18;
  for (const rf of redFlags) {
    if (rf.code === "NEGRISK_CONVERSION_ARBER") {
      score -= 30;
    } else if (rf.code === "LIVE_SPORTS_PROP_FARMER") {
      score -= 12;
    } else {
      score -= rf.severity === "HIGH" ? 16 : 8;
    }
  }

  // Subtle extended-period win-rate nudge (-6..+6 pts max) when >= 10 resolved positions exist.
  // Centered at 55% win rate so high-consistency long-horizon whales get a gentle boost without dominating C-Score.
  const resolvedWins = Math.max(0, Number(params.resolvedWins ?? 0) || 0);
  const resolvedLosses = Math.max(0, Number(params.resolvedLosses ?? 0) || 0);
  const resolvedSampleCount = resolvedWins + resolvedLosses;
  const resolvedWinRatePct =
    resolvedSampleCount > 0 ? Number(((resolvedWins / resolvedSampleCount) * 100).toFixed(1)) : null;
  const resolvedSpanDays =
    typeof params.resolvedSpanDays === "number" &&
    Number.isFinite(params.resolvedSpanDays) &&
    params.resolvedSpanDays >= 0
      ? Number(params.resolvedSpanDays.toFixed(1))
      : null;

  let winRateScoreNudge = 0;
  if (resolvedSampleCount >= 10 && resolvedWinRatePct !== null) {
    const winRateRatio = resolvedWins / resolvedSampleCount;
    const sampleWeight = Math.min(1, resolvedSampleCount / 40);
    const spanWeight =
      resolvedSpanDays !== null && resolvedSpanDays > 0
        ? Math.min(1, Math.max(0.5, resolvedSpanDays / 30))
        : 0.75;
    const rawDelta = ((winRateRatio - 0.55) / 0.25) * 6; // +6 at 80%+, 0 at 55%, -6 at 30%-
    const clampedDelta = Math.max(-6, Math.min(6, rawDelta));
    winRateScoreNudge = Math.round(clampedDelta * sampleWeight * spanWeight);
    score += winRateScoreNudge;
  }

  let copyabilityScore = Math.max(0, Math.min(100, Math.round(score)));
  // Hard cap smart-contract NegRisk arbers so they can NEVER be misgraded A/B on the leaderboard
  if (isNegRiskArber) {
    copyabilityScore = Math.min(copyabilityScore, 42);
  }

  let copyabilityGrade: CopyabilityGrade;
  if (isNegRiskArber) {
    copyabilityGrade = copyabilityScore >= 30 ? "D" : "F";
  } else if (copyabilityScore >= 80 && slip10.simulatedCopierPnlUsd > 0) {
    copyabilityGrade = "A";
  } else if (copyabilityScore >= 65 && slip10.simulatedCopierPnlUsd > 0) {
    copyabilityGrade = "B";
  } else if (copyabilityScore >= 48) {
    copyabilityGrade = "C";
  } else if (copyabilityScore >= 30) {
    copyabilityGrade = "D";
  } else {
    copyabilityGrade = "F";
  }

  const gradeSummary = isNegRiskArber
    ? `Uncopyable smart-contract NegRisk arber (${convCount} conversions, ${mergeCount} merges). Wallet exits baskets on-chain in seconds — single-leg copiers inherit unhedged bag risk.`
    : copyabilityGrade === "A"
      ? `High C-Score copyable edge. Net copier PnL stays strongly positive (+$${slip10.simulatedCopierPnlUsd.toLocaleString()}) after Nov 2026 taker fees and 1.0¢ slippage (${slip10.dragPctOfVolume}% drag across ${logicalOrderCount} order episodes).`
      : copyabilityGrade === "B"
        ? `Copyable with discipline. Positive net copier PnL (+$${slip10.simulatedCopierPnlUsd.toLocaleString()}) at 1.0¢ slippage; use Strict/Balanced Guardrails to cap adverse fills.`
        : copyabilityGrade === "C"
          ? `Marginal taker copyability. Fee + slippage drag (${slip10.dragPctOfVolume}% of volume) erodes most taker edge — consider selective limit entries and watch for adverse selection.`
          : copyabilityGrade === "D"
            ? `Poor copyability. High fee drag (${slip10.dragPctOfVolume}%), shallow books, or rapid turnover erode expected returns for copiers.`
            : `Uncopyable trap for retail copiers. Despite $${naivePnlUsd.toLocaleString()} headline PnL, Nov 2026 taker fees and 1.0¢ fill delay push copiers to $${slip10.simulatedCopierPnlUsd.toLocaleString()}.`;

  const categoryBreakdown: WhaleCategoryBreakdown[] = Array.from(catMap.entries())
    .map(([category, stats]) => ({
      category,
      feeRate: POLYMARKET_2026_FEE_RATES[category],
      tradeCount: stats.count,
      volumeUsd: Number((stats.volumeUsd * volumeScale).toFixed(2)),
      shareOfVolumePct:
        sampledVolumeUsd > 0 ? Number(((stats.volumeUsd / sampledVolumeUsd) * 100).toFixed(1)) : 0,
      estimatedFeeDragUsd: Number((stats.feeDragUsd * volumeScale).toFixed(2))
    }))
    .sort((a, b) => b.volumeUsd - a.volumeUsd);

  return {
    address: params.address.toLowerCase(),
    displayName: params.displayName,
    auditedAt: Date.now(),
    tradeCount: trades.length,
    logicalOrderCount,
    totalVolumeUsd: Number(totalVolumeUsd.toFixed(2)),
    naivePnlUsd: Number(naivePnlUsd.toFixed(2)),
    naiveRoiPct: Number(naiveRoiPct.toFixed(2)),
    scenarios: { slip05, slip10, slip20 },
    makerSimulatedPnlUsd,
    makerSimulatedPnlLowUsd,
    makerSimulatedPnlHighUsd,
    makerFillCaptureRatio: midCapture,
    makerCaveat,
    avgEntryPrice: Number(avgEntryPrice.toFixed(4)),
    avgHoldMinutes: Number(avgHoldMinutes.toFixed(1)),
    cryptoSharePct: Number(cryptoSharePct.toFixed(1)),
    geopoliticsSharePct: Number(geopoliticsSharePct.toFixed(1)),
    peakFeeZoneSharePct: Number(peakFeeZoneSharePct.toFixed(1)),
    resolvedWinRatePct,
    resolvedSampleCount,
    resolvedSpanDays,
    winRateScoreNudge,
    whaleArchetype,
    arbActivityRatioPct,
    livePropSharePct,
    copyabilityGrade,
    copyabilityScore,
    gradeSummary,
    redFlags,
    categoryBreakdown,
    recentTrades: trades.slice(0, 50),
    rateLimitWarning: params.rateLimitWarning ?? null
  };
}

// ============================================================================
// NullClear Polymarket Policy Engine (Hard Guardrails)
// ============================================================================

export type PolyWebhookFormat = "json" | "discord";

export interface PolymarketPolicyConfig {
  id?: string;
  userId: string;
  walletAddress?: string | null;
  mode: "paper" | "live";
  riskMode?: PolyRiskModeId;
  maxTradeUsd: number;
  maxDailySpendUsd: number;
  maxDailyLossUsd: number;
  maxSlippageCents: number;
  maxFeeDragPct: number;
  makerOnlyMode: boolean;
  allowedCategories: PolymarketCategory[];
  blockedCategories: PolymarketCategory[];
  webhookUrl?: string | null;
  webhookFormat?: PolyWebhookFormat;
  active: boolean;
  updatedAt?: number;
}

export const DEFAULT_POLY_POLICY: Omit<PolymarketPolicyConfig, "userId"> = {
  mode: "paper",
  riskMode: "balanced",
  maxTradeUsd: 100,
  maxDailySpendUsd: 500,
  maxDailyLossUsd: 75,
  maxSlippageCents: 1.0,
  maxFeeDragPct: 2.5,
  makerOnlyMode: false,
  allowedCategories: [
    "geopolitics",
    "politics",
    "economics",
    "finance",
    "sports",
    "tech",
    "elections",
    "culture",
    "weather",
    "mentions",
    "crypto"
  ],
  blockedCategories: ["crypto_short", "combos"],
  webhookUrl: null,
  webhookFormat: "json",
  active: true
};

export interface PolymarketCandidateOrder {
  assetId: string;
  marketTitle: string;
  category: string | PolymarketCategory;
  side: "BUY" | "SELL";
  orderSizeUsd: number;
  triggerPrice: number; // Whale fill price or intended limit price
  liveBookAsk: number; // Current best ask (or bid for SELL)
  tickSize?: number | string;
  postOnly?: boolean;
  whaleAddress?: string | null;
  liveApiFeeRate?: number | null;
  builderFeePct?: number;
}

export interface PolymarketAccountState {
  rolling24hSpendUsd: number;
  dailyRealizedAndMtmLossUsd: number; // Positive number representing USD loss today
}

export type PolicyRejectionCode =
  | "POLICY_INACTIVE"
  | "MAX_TRADE_EXCEEDED"
  | "DAILY_SPEND_CAP_HIT"
  | "DAILY_LOSS_CIRCUIT_BREAKER"
  | "SLIPPAGE_EXCEEDED"
  | "FEE_DRAG_TOO_HIGH"
  | "CATEGORY_BLOCKED"
  | "CATEGORY_NOT_ALLOWED"
  | "MAKER_ONLY_REQUIRED"
  | "INVALID_ORDER_PARAMS";

export interface PolicyRuleCheck {
  rule: string;
  passed: boolean;
  code?: PolicyRejectionCode;
  detail: string;
}

export interface PolymarketPolicyEvaluationResult {
  verdict: "ALLOWED" | "BLOCKED";
  primaryRejectionCode: PolicyRejectionCode | null;
  rejectionCodes: PolicyRejectionCode[];
  category: PolymarketCategory;
  executionPrice: number;
  flooredLimitPrice: number;
  shares: number;
  slippageCents: number;
  polymarketFeeUsd: number;
  polymarketFeePct: number;
  combinedFeeDragPct: number;
  checks: PolicyRuleCheck[];
}

export function evaluatePolymarketPolicy(
  policy: PolymarketPolicyConfig,
  candidate: PolymarketCandidateOrder,
  accountState: PolymarketAccountState
): PolymarketPolicyEvaluationResult {
  const category = normalizePolymarketCategory(candidate.category);
  const tickSize = candidate.tickSize ?? 0.01;
  const checks: PolicyRuleCheck[] = [];
  const rejectionCodes: PolicyRejectionCode[] = [];

  const fail = (rule: string, code: PolicyRejectionCode, detail: string) => {
    checks.push({ rule, passed: false, code, detail });
    rejectionCodes.push(code);
  };
  const pass = (rule: string, detail: string) => {
    checks.push({ rule, passed: true, detail });
  };

  if (!policy.active) {
    fail("policyActive", "POLICY_INACTIVE", "Trading policy is currently paused/inactive.");
  } else {
    pass("policyActive", "Policy is active.");
  }

  const orderSizeUsd = Number(candidate.orderSizeUsd);
  const triggerPrice = Number(candidate.triggerPrice);
  const liveBookAsk = Number(candidate.liveBookAsk);

  if (
    !Number.isFinite(orderSizeUsd) ||
    orderSizeUsd <= 0 ||
    !Number.isFinite(triggerPrice) ||
    triggerPrice <= 0 ||
    triggerPrice >= 1 ||
    !Number.isFinite(liveBookAsk) ||
    liveBookAsk <= 0 ||
    liveBookAsk >= 1
  ) {
    fail("orderParams", "INVALID_ORDER_PARAMS", "Order size or probability prices are out of valid (0, 1) bounds.");
  }

  // Effective execution price
  const isPostOnly = Boolean(candidate.postOnly);
  const targetRawPrice = isPostOnly ? Math.min(triggerPrice, liveBookAsk) : liveBookAsk;
  const flooredLimitPrice = floorToTickSize(
    Math.min(0.999, Math.max(0.001, targetRawPrice)),
    tickSize
  );
  const executionPrice = flooredLimitPrice;
  const shares = executionPrice > 0 ? orderSizeUsd / executionPrice : 0;

  // Slippage calculation (in cents)
  const rawSlipCents =
    candidate.side === "BUY"
      ? Math.max(0, (liveBookAsk - triggerPrice) * 100)
      : Math.max(0, (triggerPrice - liveBookAsk) * 100);
  const slippageCents = isPostOnly ? 0 : Number(rawSlipCents.toFixed(3));

  // Fee & combined drag calculation
  const feeCalc = calculatePolymarketTakerFee({
    shares,
    price: executionPrice,
    category,
    postOnly: isPostOnly,
    liveApiFeeRate: candidate.liveApiFeeRate
  });
  const slippagePct = executionPrice > 0 ? (slippageCents / (executionPrice * 100)) * 100 : 0;
  const builderFeePct = candidate.builderFeePct ?? 0;
  const combinedFeeDragPct = Number(
    (feeCalc.effectiveFeePct + slippagePct + builderFeePct).toFixed(3)
  );

  // 1. maxTradeUsd
  if (orderSizeUsd > policy.maxTradeUsd) {
    fail(
      "maxTradeUsd",
      "MAX_TRADE_EXCEEDED",
      `Order $${orderSizeUsd.toFixed(2)} exceeds hard maxTradeUsd ceiling of $${policy.maxTradeUsd.toFixed(2)}.`
    );
  } else {
    pass("maxTradeUsd", `Order $${orderSizeUsd.toFixed(2)} <= $${policy.maxTradeUsd.toFixed(2)}.`);
  }

  // 2. maxDailySpendUsd
  const projectedDailySpend = Math.max(0, accountState.rolling24hSpendUsd) + orderSizeUsd;
  if (projectedDailySpend > policy.maxDailySpendUsd) {
    fail(
      "maxDailySpendUsd",
      "DAILY_SPEND_CAP_HIT",
      `Projected 24h spend $${projectedDailySpend.toFixed(2)} exceeds maxDailySpendUsd cap of $${policy.maxDailySpendUsd.toFixed(2)}.`
    );
  } else {
    pass(
      "maxDailySpendUsd",
      `Projected 24h spend $${projectedDailySpend.toFixed(2)} <= $${policy.maxDailySpendUsd.toFixed(2)}.`
    );
  }

  // 3. maxDailyLossUsd circuit breaker
  const dailyLoss = Math.max(0, accountState.dailyRealizedAndMtmLossUsd);
  if (dailyLoss >= policy.maxDailyLossUsd) {
    fail(
      "maxDailyLossUsd",
      "DAILY_LOSS_CIRCUIT_BREAKER",
      `Daily loss $${dailyLoss.toFixed(2)} breached maxDailyLossUsd circuit breaker ($${policy.maxDailyLossUsd.toFixed(2)}). Execution locked.`
    );
  } else {
    pass(
      "maxDailyLossUsd",
      `Daily loss $${dailyLoss.toFixed(2)} < circuit breaker $${policy.maxDailyLossUsd.toFixed(2)}.`
    );
  }

  // 4. makerOnlyMode
  if (policy.makerOnlyMode && !isPostOnly) {
    fail(
      "makerOnlyMode",
      "MAKER_ONLY_REQUIRED",
      "Policy requires postOnly Maker limit orders (0% Polymarket fee); taker execution rejected."
    );
  } else {
    pass(
      "makerOnlyMode",
      policy.makerOnlyMode ? "Order is postOnly Maker (0% Polymarket fee)." : "Taker or Maker permitted."
    );
  }

  // 5. maxSlippageCents
  if (slippageCents > policy.maxSlippageCents) {
    fail(
      "maxSlippageCents",
      "SLIPPAGE_EXCEEDED",
      `Live book slippage ${slippageCents.toFixed(2)}¢ exceeds maxSlippageCents limit (${policy.maxSlippageCents.toFixed(2)}¢).`
    );
  } else {
    pass(
      "maxSlippageCents",
      `Slippage ${slippageCents.toFixed(2)}¢ <= ${policy.maxSlippageCents.toFixed(2)}¢.`
    );
  }

  // 6. maxFeeDragPct
  if (combinedFeeDragPct > policy.maxFeeDragPct) {
    fail(
      "maxFeeDragPct",
      "FEE_DRAG_TOO_HIGH",
      `Combined 2026 fee + slippage drag (${combinedFeeDragPct.toFixed(2)}%) exceeds maxFeeDragPct (${policy.maxFeeDragPct.toFixed(2)}%).`
    );
  } else {
    pass(
      "maxFeeDragPct",
      `Combined drag ${combinedFeeDragPct.toFixed(2)}% <= ${policy.maxFeeDragPct.toFixed(2)}%.`
    );
  }

  // 7. Category allow/block lists
  const blocked = (policy.blockedCategories || []).map((c) => normalizePolymarketCategory(c));
  const allowed = (policy.allowedCategories || []).map((c) => normalizePolymarketCategory(c));
  if (blocked.includes(category)) {
    fail(
      "blockedCategories",
      "CATEGORY_BLOCKED",
      `Category '${category}' (feeRate ${(feeCalc.feeRate * 100).toFixed(1)}%) is explicitly blocked by policy.`
    );
  } else if (allowed.length > 0 && !allowed.includes(category)) {
    fail(
      "allowedCategories",
      "CATEGORY_NOT_ALLOWED",
      `Category '${category}' is not in policy allowedCategories [${allowed.join(", ")}].`
    );
  } else {
    pass("categories", `Category '${category}' permitted by policy.`);
  }

  const verdict = rejectionCodes.length === 0 ? "ALLOWED" : "BLOCKED";
  return {
    verdict,
    primaryRejectionCode: rejectionCodes[0] ?? null,
    rejectionCodes,
    category,
    executionPrice,
    flooredLimitPrice,
    shares: Number(shares.toFixed(4)),
    slippageCents,
    polymarketFeeUsd: Number(feeCalc.netFeeUsd.toFixed(4)),
    polymarketFeePct: Number(feeCalc.effectiveFeePct.toFixed(3)),
    combinedFeeDragPct,
    checks
  };
}
