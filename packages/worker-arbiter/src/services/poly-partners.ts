import {
  NULLCLEAR_TREASURY_ADDRESS,
  POLYMARKET_USDC_CONTRACTS,
  POLY_PASS_PLANS,
  type PolyPassBillingCycle,
  type PolyPassPlanSpec,
  type PolyPassTier,
  type PolyPaymentChain,
  type PolymarketCategory
} from "@nullclear/shared";
import type { Env } from "../env.js";

const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const PARTNER_SETTLEMENT_HOLD_MS = 7 * 86_400_000; // 7-day verification & refund window; weekly USDC sweeps
export const PARTNER_MIN_PAYOUT_USDC = 25;

export interface PolyPartnerRecord {
  handle: string;
  displayName: string;
  payoutWallet: string;
  payoutChain: PolyPaymentChain;
  revShareBps: number; // 5000 = 50%
  approved: boolean;
  channelNote?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PolyReferralRecord {
  visitorKey: string;
  partnerHandle: string;
  landingPath: string;
  firstSeenAt: number;
}

export interface PolyPassRecord {
  id: string;
  walletAddress: string;
  planId: PolyPassPlanSpec["id"];
  tier: PolyPassTier;
  billingCycle: PolyPassBillingCycle;
  chain: PolyPaymentChain;
  amountUsdc: number;
  txHash: string;
  partnerHandle: string | null;
  partnerCommissionUsdc: number;
  commissionStatus: "none" | "accrued" | "eligible" | "paid" | "self_referral_blocked";
  commissionEligibleAt: number | null;
  payoutTxHash: string | null;
  startsAt: number;
  expiresAt: number;
  status: "active" | "expired" | "revoked";
  createdAt: number;
}

export interface DodgedBulletRecord {
  id: string;
  receiptId: string;
  userId: string;
  whaleAddress: string | null;
  assetId: string;
  marketTitle: string;
  category: PolymarketCategory;
  side: "BUY" | "SELL";
  orderSizeUsd: number;
  triggerPrice: number;
  liveBookAsk: number;
  rejectionCode: string;
  estimatedFeeSavedUsd: number;
  estimatedSlippageSavedUsd: number;
  totalFrictionSavedUsd: number;
  resolutionPrice: number | null;
  counterfactualPnlUsd: number | null;
  status: "open" | "resolved";
  createdAt: number;
  resolvedAt: number | null;
}

export interface DodgedBulletsSummary {
  userId: string;
  blockedCount: number;
  totalFeeSavedUsd: number;
  totalSlippageSavedUsd: number;
  totalFrictionSavedUsd: number;
  resolvedCount: number;
  resolvedNetSavedUsd: number;
  items: DodgedBulletRecord[];
}

export interface PartnerDashboardReport {
  partner: PolyPartnerRecord;
  minPayoutUsdc: number;
  settlementWindowDays: number;
  links: {
    leaderboard: string;
    calculator: string;
    terminal: string;
    pricing: string;
    whaleTemplate: string;
  };
  stats: {
    totalAttributedPasses: number;
    activePasses: number;
    totalVolumeUsdc: number;
    accruedPendingUsdc: number;
    eligibleForSweepUsdc: number;
    paidUsdc: number;
    totalEarnedUsdc: number;
    payoutReady: boolean;
  };
  recentPasses: Array<{
    id: string;
    planId: string;
    tier: PolyPassTier;
    billingCycle: PolyPassBillingCycle;
    chain: PolyPaymentChain;
    amountUsdc: number;
    partnerCommissionUsdc: number;
    commissionStatus: string;
    commissionEligibleAt: number | null;
    payoutTxHash: string | null;
    buyerMasked: string;
    createdAt: number;
    expiresAt: number;
  }>;
}

export function normalizePartnerHandle(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_-]/g, "");
  if (cleaned.length < 2 || cleaned.length > 40) return null;
  return cleaned;
}

export interface IPolyCommercialStore {
  upsertPartner(partner: PolyPartnerRecord): Promise<PolyPartnerRecord>;
  getPartner(handle: string): Promise<PolyPartnerRecord | null>;
  listPartners(): Promise<PolyPartnerRecord[]>;
  recordReferralFirstTouch(ref: PolyReferralRecord): Promise<PolyReferralRecord>;
  getReferralByVisitor(visitorKey: string): Promise<PolyReferralRecord | null>;
  getPassByTxHash(txHash: string): Promise<PolyPassRecord | null>;
  savePass(pass: PolyPassRecord): Promise<PolyPassRecord>;
  getActivePassByWallet(walletAddress: string): Promise<PolyPassRecord | null>;
  listPassesByPartner(partnerHandle: string, limit?: number): Promise<PolyPassRecord[]>;
  markPartnerPassesPaid(
    partnerHandle: string,
    payoutTxHash: string,
    now?: number
  ): Promise<{ updatedCount: number; totalPaidUsdc: number }>;
  saveDodgedBullet(record: DodgedBulletRecord): Promise<DodgedBulletRecord>;
  listDodgedBullets(userId: string, limit?: number): Promise<DodgedBulletRecord[]>;
  reset(): void;
}

class MemoryPolyCommercialStore implements IPolyCommercialStore {
  private partners = new Map<string, PolyPartnerRecord>();
  private referrals = new Map<string, PolyReferralRecord>();
  private passes = new Map<string, PolyPassRecord>();
  private dodged: DodgedBulletRecord[] = [];

  constructor() {
    this.seedDemoPartner();
  }

  private seedDemoPartner(): void {
    const now = Date.now();
    this.partners.set("nullclear_demo", {
      handle: "nullclear_demo",
      displayName: "NullClear Launch Partner Demo",
      payoutWallet: "0x000000000000000000000000000000000000dEaD".toLowerCase(),
      payoutChain: "polygon",
      revShareBps: 5000,
      approved: true,
      channelNote: "Public read-only demo dashboard for partner evaluation",
      createdAt: now,
      updatedAt: now
    });
  }

  reset(): void {
    this.partners.clear();
    this.referrals.clear();
    this.passes.clear();
    this.dodged = [];
    this.seedDemoPartner();
  }

  async upsertPartner(partner: PolyPartnerRecord): Promise<PolyPartnerRecord> {
    const key = partner.handle.toLowerCase();
    const saved: PolyPartnerRecord = {
      ...partner,
      handle: key,
      payoutWallet: partner.payoutWallet.toLowerCase(),
      updatedAt: Date.now()
    };
    this.partners.set(key, saved);
    return saved;
  }

  async getPartner(handle: string): Promise<PolyPartnerRecord | null> {
    return this.partners.get(handle.toLowerCase()) ?? null;
  }

  async listPartners(): Promise<PolyPartnerRecord[]> {
    return Array.from(this.partners.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async recordReferralFirstTouch(ref: PolyReferralRecord): Promise<PolyReferralRecord> {
    const key = ref.visitorKey.toLowerCase();
    const existing = this.referrals.get(key);
    if (existing) return existing;
    const saved = { ...ref, visitorKey: key, partnerHandle: ref.partnerHandle.toLowerCase() };
    this.referrals.set(key, saved);
    return saved;
  }

  async getReferralByVisitor(visitorKey: string): Promise<PolyReferralRecord | null> {
    return this.referrals.get(visitorKey.toLowerCase()) ?? null;
  }

  async getPassByTxHash(txHash: string): Promise<PolyPassRecord | null> {
    const target = txHash.toLowerCase();
    for (const p of this.passes.values()) {
      if (p.txHash.toLowerCase() === target) return p;
    }
    return null;
  }

  async savePass(pass: PolyPassRecord): Promise<PolyPassRecord> {
    this.passes.set(pass.id, pass);
    return pass;
  }

  async getActivePassByWallet(walletAddress: string): Promise<PolyPassRecord | null> {
    const w = walletAddress.toLowerCase();
    const now = Date.now();
    const matching = Array.from(this.passes.values())
      .filter((p) => p.walletAddress.toLowerCase() === w && p.status === "active" && p.expiresAt > now)
      .sort((a, b) => b.expiresAt - a.expiresAt);
    return matching[0] ?? null;
  }

  async listPassesByPartner(partnerHandle: string, limit = 50): Promise<PolyPassRecord[]> {
    const h = partnerHandle.toLowerCase();
    return Array.from(this.passes.values())
      .filter((p) => p.partnerHandle?.toLowerCase() === h)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }

  async markPartnerPassesPaid(
    partnerHandle: string,
    payoutTxHash: string,
    now = Date.now()
  ): Promise<{ updatedCount: number; totalPaidUsdc: number }> {
    const h = partnerHandle.toLowerCase();
    let updatedCount = 0;
    let totalPaidUsdc = 0;
    for (const p of this.passes.values()) {
      if (
        p.partnerHandle?.toLowerCase() === h &&
        (p.commissionStatus === "accrued" || p.commissionStatus === "eligible") &&
        (p.commissionEligibleAt ?? 0) <= now
      ) {
        p.commissionStatus = "paid";
        p.payoutTxHash = payoutTxHash;
        updatedCount += 1;
        totalPaidUsdc += p.partnerCommissionUsdc;
      }
    }
    return { updatedCount, totalPaidUsdc: Number(totalPaidUsdc.toFixed(2)) };
  }

  async saveDodgedBullet(record: DodgedBulletRecord): Promise<DodgedBulletRecord> {
    const idx = this.dodged.findIndex((d) => d.receiptId === record.receiptId);
    if (idx >= 0) this.dodged[idx] = record;
    else this.dodged.unshift(record);
    return record;
  }

  async listDodgedBullets(userId: string, limit = 40): Promise<DodgedBulletRecord[]> {
    return this.dodged
      .filter((d) => d.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }
}

class D1PolyCommercialStore implements IPolyCommercialStore {
  constructor(private db: D1Database) {}

  reset(): void {
    // No-op for production D1
  }

  private mapPartner(row: any): PolyPartnerRecord {
    return {
      handle: String(row.handle),
      displayName: String(row.display_name),
      payoutWallet: String(row.payout_wallet).toLowerCase(),
      payoutChain: row.payout_chain === "base" ? "base" : "polygon",
      revShareBps: Number(row.rev_share_bps ?? 5000),
      approved: Number(row.approved ?? 0) === 1,
      channelNote: row.channel_note ?? null,
      createdAt: Number(row.created_at || 0),
      updatedAt: Number(row.updated_at || 0)
    };
  }

  private mapPass(row: any): PolyPassRecord {
    return {
      id: String(row.id),
      walletAddress: String(row.wallet_address).toLowerCase(),
      planId: row.plan_id as PolyPassPlanSpec["id"],
      tier: row.tier === "pro" ? "pro" : "starter",
      billingCycle: row.billing_cycle === "90d" ? "90d" : "30d",
      chain: row.chain === "base" ? "base" : "polygon",
      amountUsdc: Number(row.amount_usdc || 0),
      txHash: String(row.tx_hash),
      partnerHandle: row.partner_handle ? String(row.partner_handle) : null,
      partnerCommissionUsdc: Number(row.partner_commission_usdc || 0),
      commissionStatus: row.commission_status as PolyPassRecord["commissionStatus"],
      commissionEligibleAt:
        row.commission_eligible_at !== null && row.commission_eligible_at !== undefined
          ? Number(row.commission_eligible_at)
          : null,
      payoutTxHash: row.payout_tx_hash ?? null,
      startsAt: Number(row.starts_at || 0),
      expiresAt: Number(row.expires_at || 0),
      status: row.status as PolyPassRecord["status"],
      createdAt: Number(row.created_at || 0)
    };
  }

  private mapDodged(row: any): DodgedBulletRecord {
    return {
      id: String(row.id),
      receiptId: String(row.receipt_id),
      userId: String(row.user_id),
      whaleAddress: row.whale_address ?? null,
      assetId: String(row.asset_id),
      marketTitle: String(row.market_title),
      category: row.category as PolymarketCategory,
      side: row.side === "SELL" ? "SELL" : "BUY",
      orderSizeUsd: Number(row.order_size_usd || 0),
      triggerPrice: Number(row.trigger_price || 0),
      liveBookAsk: Number(row.live_book_ask || 0),
      rejectionCode: String(row.rejection_code),
      estimatedFeeSavedUsd: Number(row.estimated_fee_saved_usd || 0),
      estimatedSlippageSavedUsd: Number(row.estimated_slippage_saved_usd || 0),
      totalFrictionSavedUsd: Number(row.total_friction_saved_usd || 0),
      resolutionPrice:
        row.resolution_price !== null && row.resolution_price !== undefined
          ? Number(row.resolution_price)
          : null,
      counterfactualPnlUsd:
        row.counterfactual_pnl_usd !== null && row.counterfactual_pnl_usd !== undefined
          ? Number(row.counterfactual_pnl_usd)
          : null,
      status: row.status === "resolved" ? "resolved" : "open",
      createdAt: Number(row.created_at || 0),
      resolvedAt:
        row.resolved_at !== null && row.resolved_at !== undefined ? Number(row.resolved_at) : null
    };
  }

  async upsertPartner(partner: PolyPartnerRecord): Promise<PolyPartnerRecord> {
    const now = Date.now();
    const handle = partner.handle.toLowerCase();
    const wallet = partner.payoutWallet.toLowerCase();
    await this.db
      .prepare(
        `INSERT INTO poly_partners
          (handle, display_name, payout_wallet, payout_chain, rev_share_bps, approved, channel_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(handle) DO UPDATE SET
          display_name = excluded.display_name,
          payout_wallet = excluded.payout_wallet,
          payout_chain = excluded.payout_chain,
          rev_share_bps = excluded.rev_share_bps,
          approved = excluded.approved,
          channel_note = excluded.channel_note,
          updated_at = excluded.updated_at`
      )
      .bind(
        handle,
        partner.displayName,
        wallet,
        partner.payoutChain,
        partner.revShareBps,
        partner.approved ? 1 : 0,
        partner.channelNote ?? null,
        partner.createdAt || now,
        now
      )
      .run();
    return { ...partner, handle, payoutWallet: wallet, updatedAt: now };
  }

  async getPartner(handle: string): Promise<PolyPartnerRecord | null> {
    const h = handle.toLowerCase();
    const row = await this.db
      .prepare("SELECT * FROM poly_partners WHERE handle = ?")
      .bind(h)
      .first();
    if (row) return this.mapPartner(row);
    if (h === "nullclear_demo") {
      return {
        handle: "nullclear_demo",
        displayName: "NullClear Launch Partner Demo",
        payoutWallet: "0x000000000000000000000000000000000000dead",
        payoutChain: "polygon",
        revShareBps: 5000,
        approved: true,
        channelNote: "Public read-only demo dashboard for partner evaluation",
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
    }
    return null;
  }

  async listPartners(): Promise<PolyPartnerRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM poly_partners ORDER BY updated_at DESC LIMIT 200")
      .all();
    return (res.results || []).map((r: any) => this.mapPartner(r));
  }

  async recordReferralFirstTouch(ref: PolyReferralRecord): Promise<PolyReferralRecord> {
    const key = ref.visitorKey.toLowerCase();
    const handle = ref.partnerHandle.toLowerCase();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO poly_referrals (visitor_key, partner_handle, landing_path, first_seen_at)
         VALUES (?, ?, ?, ?)`
      )
      .bind(key, handle, ref.landingPath, ref.firstSeenAt)
      .run();
    return (await this.getReferralByVisitor(key)) ?? { ...ref, visitorKey: key, partnerHandle: handle };
  }

  async getReferralByVisitor(visitorKey: string): Promise<PolyReferralRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM poly_referrals WHERE visitor_key = ?")
      .bind(visitorKey.toLowerCase())
      .first();
    if (!row) return null;
    return {
      visitorKey: String(row.visitor_key),
      partnerHandle: String(row.partner_handle),
      landingPath: String(row.landing_path),
      firstSeenAt: Number(row.first_seen_at || 0)
    };
  }

  async getPassByTxHash(txHash: string): Promise<PolyPassRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM poly_passes WHERE lower(tx_hash) = ?")
      .bind(txHash.toLowerCase())
      .first();
    return row ? this.mapPass(row) : null;
  }

  async savePass(pass: PolyPassRecord): Promise<PolyPassRecord> {
    await this.db
      .prepare(
        `INSERT INTO poly_passes
          (id, wallet_address, plan_id, tier, billing_cycle, chain, amount_usdc, tx_hash,
           partner_handle, partner_commission_usdc, commission_status, commission_eligible_at,
           payout_tx_hash, starts_at, expires_at, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        pass.id,
        pass.walletAddress.toLowerCase(),
        pass.planId,
        pass.tier,
        pass.billingCycle,
        pass.chain,
        pass.amountUsdc,
        pass.txHash.toLowerCase(),
        pass.partnerHandle ? pass.partnerHandle.toLowerCase() : null,
        pass.partnerCommissionUsdc,
        pass.commissionStatus,
        pass.commissionEligibleAt,
        pass.payoutTxHash,
        pass.startsAt,
        pass.expiresAt,
        pass.status,
        pass.createdAt
      )
      .run();
    return pass;
  }

  async getActivePassByWallet(walletAddress: string): Promise<PolyPassRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT * FROM poly_passes
         WHERE lower(wallet_address) = ? AND status = 'active' AND expires_at > ?
         ORDER BY expires_at DESC LIMIT 1`
      )
      .bind(walletAddress.toLowerCase(), Date.now())
      .first();
    return row ? this.mapPass(row) : null;
  }

  async listPassesByPartner(partnerHandle: string, limit = 50): Promise<PolyPassRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT * FROM poly_passes WHERE lower(partner_handle) = ? ORDER BY created_at DESC LIMIT ?`
      )
      .bind(partnerHandle.toLowerCase(), limit)
      .all();
    return (res.results || []).map((r: any) => this.mapPass(r));
  }

  async markPartnerPassesPaid(
    partnerHandle: string,
    payoutTxHash: string,
    now = Date.now()
  ): Promise<{ updatedCount: number; totalPaidUsdc: number }> {
    const h = partnerHandle.toLowerCase();
    const eligible = await this.db
      .prepare(
        `SELECT id, partner_commission_usdc FROM poly_passes
         WHERE lower(partner_handle) = ?
           AND commission_status IN ('accrued', 'eligible')
           AND COALESCE(commission_eligible_at, 0) <= ?`
      )
      .bind(h, now)
      .all();
    const rows = (eligible.results || []) as any[];
    if (rows.length === 0) return { updatedCount: 0, totalPaidUsdc: 0 };

    await this.db
      .prepare(
        `UPDATE poly_passes
         SET commission_status = 'paid', payout_tx_hash = ?
         WHERE lower(partner_handle) = ?
           AND commission_status IN ('accrued', 'eligible')
           AND COALESCE(commission_eligible_at, 0) <= ?`
      )
      .bind(payoutTxHash, h, now)
      .run();

    const total = rows.reduce((s, r) => s + Number(r.partner_commission_usdc || 0), 0);
    return { updatedCount: rows.length, totalPaidUsdc: Number(total.toFixed(2)) };
  }

  async saveDodgedBullet(record: DodgedBulletRecord): Promise<DodgedBulletRecord> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO poly_dodged_bullets
          (id, receipt_id, user_id, whale_address, asset_id, market_title, category, side,
           order_size_usd, trigger_price, live_book_ask, rejection_code,
           estimated_fee_saved_usd, estimated_slippage_saved_usd, total_friction_saved_usd,
           resolution_price, counterfactual_pnl_usd, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        record.id,
        record.receiptId,
        record.userId,
        record.whaleAddress,
        record.assetId,
        record.marketTitle,
        record.category,
        record.side,
        record.orderSizeUsd,
        record.triggerPrice,
        record.liveBookAsk,
        record.rejectionCode,
        record.estimatedFeeSavedUsd,
        record.estimatedSlippageSavedUsd,
        record.totalFrictionSavedUsd,
        record.resolutionPrice,
        record.counterfactualPnlUsd,
        record.status,
        record.createdAt,
        record.resolvedAt
      )
      .run();
    return record;
  }

  async listDodgedBullets(userId: string, limit = 40): Promise<DodgedBulletRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT * FROM poly_dodged_bullets WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`
      )
      .bind(userId, limit)
      .all();
    return (res.results || []).map((r: any) => this.mapDodged(r));
  }
}

const memoryCommercialStore = new MemoryPolyCommercialStore();

export function getPolyCommercialStore(env?: Env["Bindings"]): IPolyCommercialStore {
  if (env?.DB) {
    return new D1PolyCommercialStore(env.DB);
  }
  return memoryCommercialStore;
}

/**
 * Verify a Polygon or Base USDC ERC-20 Transfer receipt directly via JSON-RPC.
 * Ensures tx succeeded, transferred >= requiredAmountUsdc of official USDC to NullClear Treasury.
 */
export async function verifyUsdcTransferOnChain(params: {
  chain: PolyPaymentChain;
  txHash: string;
  requiredAmountUsdc: number;
  expectedTreasury: string;
  env?: Env["Bindings"];
}): Promise<{
  verified: boolean;
  fromAddress?: string;
  paidUsdc?: number;
  error?: string;
}> {
  const rpcUrl =
    params.chain === "polygon"
      ? params.env?.POLYGON_RPC_URL || "https://polygon-rpc.com"
      : params.env?.BASE_RPC_URL || params.env?.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getTransactionReceipt",
        params: [params.txHash]
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      return { verified: false, error: `RPC HTTP ${res.status} on ${params.chain}` };
    }
    const json = (await res.json()) as any;
    const receipt = json?.result;
    if (!receipt) {
      return {
        verified: false,
        error: `Transaction ${params.txHash} not yet mined on ${params.chain}. Wait a few seconds and retry.`
      };
    }
    if (receipt.status !== "0x1") {
      return { verified: false, error: "On-chain transaction reverted (status != 0x1)." };
    }

    const acceptedTokens = new Set<string>(POLYMARKET_USDC_CONTRACTS[params.chain]);
    const treasuryLower = params.expectedTreasury.toLowerCase();
    const minAtomic = BigInt(Math.round(params.requiredAmountUsdc * 1_000_000));

    for (const log of Array.isArray(receipt.logs) ? receipt.logs : []) {
      const tokenAddr = String(log?.address || "").toLowerCase();
      if (!acceptedTokens.has(tokenAddr)) continue;
      const topics: string[] = Array.isArray(log?.topics) ? log.topics : [];
      if (topics.length < 3 || String(topics[0]).toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
      const from = `0x${String(topics[1]).slice(-40)}`.toLowerCase();
      const to = `0x${String(topics[2]).slice(-40)}`.toLowerCase();
      if (to !== treasuryLower) continue;
      const valueAtomic = BigInt(log.data || "0x0");
      if (valueAtomic >= minAtomic) {
        return {
          verified: true,
          fromAddress: from,
          paidUsdc: Number((Number(valueAtomic) / 1_000_000).toFixed(2))
        };
      }
    }

    return {
      verified: false,
      error: `No qualifying USDC transfer of >= $${params.requiredAmountUsdc} to treasury ${params.expectedTreasury} found in tx logs on ${params.chain}.`
    };
  } catch (err: any) {
    return { verified: false, error: err?.message || `Failed to verify ${params.chain} receipt` };
  } finally {
    clearTimeout(timer);
  }
}

export async function activatePolyUsdcPass(params: {
  walletAddress: string;
  planId: PolyPassPlanSpec["id"];
  chain: PolyPaymentChain;
  txHash: string;
  partnerHandle?: string | null;
  skipOnchainRpcForTest?: boolean;
  env?: Env["Bindings"];
}): Promise<{
  success: boolean;
  statusCode: number;
  error?: string;
  pass?: PolyPassRecord;
  attributionNote?: string;
}> {
  const plan = POLY_PASS_PLANS[params.planId];
  if (!plan) {
    return { success: false, statusCode: 400, error: `Unknown pass planId: ${params.planId}` };
  }
  const wallet = params.walletAddress.trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(wallet)) {
    return { success: false, statusCode: 400, error: "Invalid buyer walletAddress (expected 0x EVM address)." };
  }
  const txHash = params.txHash.trim().toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(txHash)) {
    return { success: false, statusCode: 400, error: "Invalid transaction hash (expected 0x + 64 hex chars)." };
  }

  const store = getPolyCommercialStore(params.env);
  const duplicate = await store.getPassByTxHash(txHash);
  if (duplicate) {
    return {
      success: false,
      statusCode: 409,
      error: "Transaction hash already redeemed for a NullClear Poly Pass."
    };
  }

  const treasury = (
    params.env?.TREASURY_WALLET_ADDRESS || NULLCLEAR_TREASURY_ADDRESS
  ).toLowerCase();

  let paidUsdc = plan.priceUsdc;
  const isProd = (params.env?.ENVIRONMENT || "production").toLowerCase() === "production";

  if (!params.skipOnchainRpcForTest || isProd) {
    const verification = await verifyUsdcTransferOnChain({
      chain: params.chain,
      txHash,
      requiredAmountUsdc: plan.priceUsdc,
      expectedTreasury: treasury,
      env: params.env
    });
    if (!verification.verified) {
      return { success: false, statusCode: 402, error: verification.error };
    }
    paidUsdc = verification.paidUsdc ?? plan.priceUsdc;
  }

  // Partner Attribution & Anti-Self-Referral Guardrails
  let resolvedHandle = normalizePartnerHandle(params.partnerHandle);
  if (!resolvedHandle) {
    const firstTouch = await store.getReferralByVisitor(wallet);
    resolvedHandle = firstTouch ? normalizePartnerHandle(firstTouch.partnerHandle) : null;
  }

  let partnerHandle: string | null = null;
  let partnerCommissionUsdc = 0;
  let commissionStatus: PolyPassRecord["commissionStatus"] = "none";
  let commissionEligibleAt: number | null = null;
  let attributionNote = "Direct signup (no partner referral).";

  const now = Date.now();
  if (resolvedHandle) {
    const partner = await store.getPartner(resolvedHandle);
    if (!partner || !partner.approved) {
      attributionNote = `Referral '${resolvedHandle}' is not on the approved partner whitelist (prevents unverified self-referral).`;
    } else if (partner.payoutWallet.toLowerCase() === wallet) {
      partnerHandle = partner.handle;
      commissionStatus = "self_referral_blocked";
      attributionNote = `Self-referral blocked: buyer wallet matches partner '${partner.handle}' payout wallet.`;
    } else {
      partnerHandle = partner.handle;
      const revShareRate = Math.min(0.65, Math.max(0, partner.revShareBps / 10_000));
      partnerCommissionUsdc = Number((plan.priceUsdc * revShareRate).toFixed(2));
      commissionStatus = "accrued";
      commissionEligibleAt = now + PARTNER_SETTLEMENT_HOLD_MS;
      attributionNote = `Attributed to approved partner '${partner.handle}' ($${partnerCommissionUsdc.toFixed(2)} USDC 50% rev-share accrued).`;
    }
  }

  // Extend from existing active expiration if renewing early
  const existingActive = await store.getActivePassByWallet(wallet);
  const startsAt = existingActive && existingActive.expiresAt > now ? existingActive.expiresAt : now;
  const expiresAt = startsAt + plan.durationDays * 86_400_000;

  const pass: PolyPassRecord = {
    id: `ppass_${now}_${txHash.slice(2, 10)}`,
    walletAddress: wallet,
    planId: plan.id,
    tier: plan.tier,
    billingCycle: plan.billingCycle,
    chain: params.chain,
    amountUsdc: paidUsdc,
    txHash,
    partnerHandle,
    partnerCommissionUsdc,
    commissionStatus,
    commissionEligibleAt,
    payoutTxHash: null,
    startsAt,
    expiresAt,
    status: "active",
    createdAt: now
  };

  await store.savePass(pass);
  return { success: true, statusCode: 200, pass, attributionNote };
}

export async function getPartnerDashboardReport(
  handle: string,
  env?: Env["Bindings"]
): Promise<PartnerDashboardReport | null> {
  const normalized = normalizePartnerHandle(handle);
  if (!normalized) return null;
  const store = getPolyCommercialStore(env);
  const partner = await store.getPartner(normalized);
  if (!partner) return null;

  const passes = await store.listPassesByPartner(partner.handle, 100);
  const now = Date.now();
  let activePasses = 0;
  let totalVolumeUsdc = 0;
  let accruedPendingUsdc = 0;
  let eligibleForSweepUsdc = 0;
  let paidUsdc = 0;

  for (const p of passes) {
    totalVolumeUsdc += p.amountUsdc;
    if (p.status === "active" && p.expiresAt > now) activePasses += 1;
    if (p.commissionStatus === "paid") {
      paidUsdc += p.partnerCommissionUsdc;
    } else if (p.commissionStatus === "accrued" || p.commissionStatus === "eligible") {
      if ((p.commissionEligibleAt ?? 0) <= now) {
        eligibleForSweepUsdc += p.partnerCommissionUsdc;
      } else {
        accruedPendingUsdc += p.partnerCommissionUsdc;
      }
    }
  }

  const totalEarnedUsdc = Number((accruedPendingUsdc + eligibleForSweepUsdc + paidUsdc).toFixed(2));
  const eligibleRounded = Number(eligibleForSweepUsdc.toFixed(2));
  const refQ = `?ref=${encodeURIComponent(partner.handle)}`;

  return {
    partner,
    minPayoutUsdc: PARTNER_MIN_PAYOUT_USDC,
    settlementWindowDays: 7,
    links: {
      leaderboard: `https://nullclear.com/leaderboard${refQ}`,
      calculator: `https://nullclear.com/calculator${refQ}`,
      terminal: `https://nullclear.com/terminal${refQ}`,
      pricing: `https://nullclear.com/pricing${refQ}`,
      whaleTemplate: `https://nullclear.com/whale/<0xWHALE_ADDRESS>${refQ}`
    },
    stats: {
      totalAttributedPasses: passes.length,
      activePasses,
      totalVolumeUsdc: Number(totalVolumeUsdc.toFixed(2)),
      accruedPendingUsdc: Number(accruedPendingUsdc.toFixed(2)),
      eligibleForSweepUsdc: eligibleRounded,
      paidUsdc: Number(paidUsdc.toFixed(2)),
      totalEarnedUsdc,
      payoutReady: eligibleRounded >= PARTNER_MIN_PAYOUT_USDC
    },
    recentPasses: passes.slice(0, 30).map((p) => ({
      id: p.id,
      planId: p.planId,
      tier: p.tier,
      billingCycle: p.billingCycle,
      chain: p.chain,
      amountUsdc: p.amountUsdc,
      partnerCommissionUsdc: p.partnerCommissionUsdc,
      commissionStatus:
        (p.commissionStatus === "accrued" || p.commissionStatus === "eligible") &&
        (p.commissionEligibleAt ?? 0) <= now
          ? "eligible"
          : p.commissionStatus,
      commissionEligibleAt: p.commissionEligibleAt,
      payoutTxHash: p.payoutTxHash,
      buyerMasked: `${p.walletAddress.slice(0, 6)}...${p.walletAddress.slice(-4)}`,
      createdAt: p.createdAt,
      expiresAt: p.expiresAt
    }))
  };
}

export async function getDodgedBulletsSummary(
  userId: string,
  env?: Env["Bindings"]
): Promise<DodgedBulletsSummary> {
  const store = getPolyCommercialStore(env);
  const items = await store.listDodgedBullets(userId, 50);
  let totalFeeSavedUsd = 0;
  let totalSlippageSavedUsd = 0;
  let resolvedCount = 0;
  let resolvedNetSavedUsd = 0;

  for (const item of items) {
    totalFeeSavedUsd += item.estimatedFeeSavedUsd;
    totalSlippageSavedUsd += item.estimatedSlippageSavedUsd;
    if (item.status === "resolved" && typeof item.counterfactualPnlUsd === "number") {
      resolvedCount += 1;
      // Negative counterfactual PnL means skipping the trade saved the user that loss
      resolvedNetSavedUsd += -item.counterfactualPnlUsd;
    }
  }

  return {
    userId,
    blockedCount: items.length,
    totalFeeSavedUsd: Number(totalFeeSavedUsd.toFixed(2)),
    totalSlippageSavedUsd: Number(totalSlippageSavedUsd.toFixed(2)),
    totalFrictionSavedUsd: Number((totalFeeSavedUsd + totalSlippageSavedUsd).toFixed(2)),
    resolvedCount,
    resolvedNetSavedUsd: Number(resolvedNetSavedUsd.toFixed(2)),
    items
  };
}
