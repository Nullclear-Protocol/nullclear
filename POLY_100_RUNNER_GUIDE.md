# NullClear Poly — $100 Build-in-Public Non-Custodial Copy-Runner Guide

Run your own $100 wallet on Polymarket CLOB V2 guarded by NullClear's live EIP-712 Policy Co-Signer (`nullclear.com`), generating verifiable public receipts (`nullclear.dev/receipt/<id>`) and Dodged Bullets stats you can share directly on X and `r/Polymarket`.

---

## 1. Zero-Custody Safety Setup
- Create a **brand-new dedicated Polygon wallet** with **$100 USDC.e / pUSD + ~$1 POL for gas** (never reuse your main treasury wallet).
- Store its private key **strictly locally** in `.env.poly-runner` (already gitignored via `.env*`). NullClear's servers **never** see your private key.

## 2. Create `.env.poly-runner` (in repo root)
```env
# Start in paper mode for 1 hour to verify fills + receipts, then switch to live
POLY_RUNNER_MODE=paper

# Your dedicated $100 Polymarket wallet (public address sent to NullClear for receipts)
POLY_WALLET_ADDRESS=0xYOUR_DEDICATED_100_WALLET

# Only needed when POLY_RUNNER_MODE=live (stays 100% local on your PC)
POLY_PRIVATE_KEY=0xYOUR_LOCAL_PRIVATE_KEY
# If your Polymarket account uses a Proxy/Safe wallet, set its funder address + signatureType (1=Proxy, 2=Safe, 0=EOA)
POLY_FUNDER_ADDRESS=
POLY_SIGNATURE_TYPE=0

# Hard $100 bankroll guardrails enforced by NullClear EIP-712 Policy Co-Signer
POLY_BANKROLL_USD=100
POLY_TRADE_SIZE_USD=8
POLY_MAX_TRADE_USD=10
POLY_MAX_DAILY_SPEND_USD=30
POLY_MAX_DAILY_LOSS_USD=18
POLY_MAX_SLIPPAGE_CENTS=1.5
POLY_MAX_FEE_DRAG_PCT=2.5
POLY_TOP_WHALES_COUNT=3
```

## 3. Run in Paper Mode First (Zero Funds Needed)
```powershell
npx tsx scripts/poly-copy-runner.ts
```
- Warm-starts by indexing historical fills from the top 3 Grade A/B whales on `https://nullclear.com/api/poly/leaderboard`.
- Polls every 10 seconds; every new whale fill goes through `POST https://nullclear.com/api/poly/terminal/execute`, logs a public receipt URL (`https://nullclear.dev/receipt/...`), and appends to `output/poly-copy-journal.md`.

## 4. Flip to Real $100 Live Execution
1. Install the official Polymarket CLOB client locally (only needed for live mode; `ethers@5.7.2` matches `@polymarket/clob-client`'s `_signTypedData` signer API):
   ```powershell
   pnpm add -D @polymarket/clob-client ethers@5.7.2
   ```
2. Set `POLY_RUNNER_MODE=live` in `.env.poly-runner` and run:
   ```powershell
   npx tsx scripts/poly-copy-runner.ts
   ```
3. Print your ready-to-post daily X Build-in-Public summary anytime:
   ```powershell
   npx tsx scripts/poly-copy-runner.ts --summary
   ```
