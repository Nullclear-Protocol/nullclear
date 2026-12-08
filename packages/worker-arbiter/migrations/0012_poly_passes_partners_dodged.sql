-- 0012_poly_passes_partners_dodged.sql
-- NullClear Poly Commercial Engine:
-- 1. Whitelisted / Approved Partner Registry (prevents 50% self-referral abuse)
-- 2. First-Touch ?ref= Attribution Ledger
-- 3. Non-Custodial 30-Day & 90-Day Polygon/Base USDC Passes (Zero Stripe / Zero KYC)
-- 4. Dodged Bullets Counterfactual Ledger (Blocked Trades & Avoided Copy-Tax)
-- Idempotent migration for Cloudflare D1

CREATE TABLE IF NOT EXISTS poly_partners (
  handle TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  payout_wallet TEXT NOT NULL,
  payout_chain TEXT NOT NULL DEFAULT 'polygon',
  rev_share_bps INTEGER NOT NULL DEFAULT 5000,
  approved INTEGER NOT NULL DEFAULT 1,
  channel_note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_poly_partners_approved
  ON poly_partners(approved, updated_at DESC);

CREATE TABLE IF NOT EXISTS poly_referrals (
  visitor_key TEXT PRIMARY KEY,
  partner_handle TEXT NOT NULL,
  landing_path TEXT NOT NULL DEFAULT '/',
  first_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_poly_referrals_partner
  ON poly_referrals(partner_handle, first_seen_at DESC);

CREATE TABLE IF NOT EXISTS poly_passes (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  billing_cycle TEXT NOT NULL,
  chain TEXT NOT NULL DEFAULT 'polygon',
  amount_usdc REAL NOT NULL,
  tx_hash TEXT UNIQUE NOT NULL,
  partner_handle TEXT,
  partner_commission_usdc REAL NOT NULL DEFAULT 0,
  commission_status TEXT NOT NULL DEFAULT 'none',
  commission_eligible_at INTEGER,
  payout_tx_hash TEXT,
  starts_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_poly_passes_wallet
  ON poly_passes(wallet_address, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_poly_passes_partner
  ON poly_passes(partner_handle, created_at DESC);

CREATE TABLE IF NOT EXISTS poly_dodged_bullets (
  id TEXT PRIMARY KEY,
  receipt_id TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL,
  whale_address TEXT,
  asset_id TEXT NOT NULL,
  market_title TEXT NOT NULL,
  category TEXT NOT NULL,
  side TEXT NOT NULL,
  order_size_usd REAL NOT NULL,
  trigger_price REAL NOT NULL,
  live_book_ask REAL NOT NULL,
  rejection_code TEXT NOT NULL,
  estimated_fee_saved_usd REAL NOT NULL DEFAULT 0,
  estimated_slippage_saved_usd REAL NOT NULL DEFAULT 0,
  total_friction_saved_usd REAL NOT NULL DEFAULT 0,
  resolution_price REAL,
  counterfactual_pnl_usd REAL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_poly_dodged_user
  ON poly_dodged_bullets(user_id, created_at DESC);
