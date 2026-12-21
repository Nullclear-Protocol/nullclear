# NullClear — The Non-Custodial Safety Rail for AI Agent Wallets

> **Pre-Sign Transaction Firewall + Safe x402 `fetch` CLI + Zero-Loss Clearinghouse (`v1.7.0`)**  
> Stop autonomous AI agents from signing drainer approvals, buying honeypots, or burning USDC on 500s and LLM refusals across **Base, Ethereum, Arbitrum, Optimism, Polygon, BSC, and Solana**.

<p align="left">
  <a href="https://glama.ai/mcp/servers/Nullclear-Protocol/nullclear"><img src="https://glama.ai/mcp/servers/Nullclear-Protocol/nullclear/badges/score.svg" alt="NullClear MCP score on Glama" /></a>
  <a href="https://mcpservers.org/servers/nullclear-protocol/nullclear"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" /></a>
  <a href="https://satohub.ai/verify/nullclear-arbiter?utm_source=badge&utm_medium=embed"><img src="https://satohub.ai/api/badge/nullclear-arbiter" alt="Sato Score" /></a>
  <a href="https://basescan.org/address/0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"><img src="https://img.shields.io/badge/ERC--8004-Agent_%23124595-3b82f6" alt="ERC-8004 Agent #124595" /></a>
  <a href="https://github.com/Nullclear-Protocol/nullclear/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-10b981" alt="MIT License" /></a>
</p>

## 30-Second Quickstart (Zero Registration, Zero API Key)

**1. Safe HTTP / x402 `fetch` CLI** (same 1-line habit as `agentcash`, with refusal & 5xx guardrails built in):
```bash
npx -y @nullclear/mcp fetch https://api.nullclear.dev/v1/bazaar/guard --sample
```

**2. 1-Call 7-Chain Pre-Sign Transaction Firewall** (10 free calls/day/IP):
```bash
curl -s -X POST https://api.nullclear.dev/v1/guard \
  -H "Content-Type: application/json" \
  -d '{"chain":"base","from":"0x000000000000000000000000000000000000dEaD","to":"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913","data":"0x095ea7b30000000000000000000000001111111111111111111111111111111111111111ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","value":"0x0"}'
```
Returns deterministic `recommendedAgentAction`: `EXECUTE_SAFE`, `CAUTION_HIGH_RISK`, `ABORT_CRITICAL_TRAP`, `ABORT_DRAINER_APPROVAL`, or `ABORT_WILL_REVERT`.

**3. Low-Context Remote MCP Servers** (70–78% smaller tool schemas, zero install):
```bash
claude mcp add --transport http nullclear-guard  https://api.nullclear.dev/mcp/guard   # 3 tools: guard, decode, simulate
claude mcp add --transport http nullclear-scan   https://api.nullclear.dev/mcp/scan    # 3 tools: scan, inspect, paid audit
claude mcp add --transport http nullclear-escrow https://api.nullclear.dev/mcp/escrow  # 4 tools: escrow, wallet, score, KYA
claude mcp add --transport http nullclear        https://api.nullclear.dev/mcp         # full 14-tool server
```

**4. Drop-In Guarded JSON-RPC** (`$1–$100` Prepaid Pass, `<5ms` KV auth, 0-credit reads):
```bash
BASE_RPC_URL=https://api.nullclear.dev/rpc/base/<nc_live_api_key>
```

---

## Core Surfaces (`nullclear.dev`)

| Surface | Endpoint | What It Does |
| :--- | :--- | :--- |
| **1-Call Pre-Sign Firewall** | `POST /v1/guard` | Unwraps Multicall3 / Universal Router / Safe calldata, audits EIP-712 Permits & Solana wire txs, runs `eth_simulateV1` asset diffs, and scans touched tokens across 7 chains. |
| **Token & Proxy Forensics** | `GET /v1/scan/:chain/:address` · `/v1/inspect/:chain/:address` | Honeypot/tax consensus, Token-2022 extensions, EIP-1967/1822/Beacon/Diamond/Safe proxy reader, Sourcify v2 ABI + CFG risk flags. |
| **Zero-Auth Schema Previews** | `GET /v1/bazaar/*?sample=1` | Free redacted JSON previews on `/guard`, `/token-security`, `/token-verdict`, `/inspect`, `/due-diligence`, `/wallet-risk`, and `/market-oracle`. |
| **x402 Schema Clearinghouse** | `POST /v1/clear` | Deferred EIP-3009 USDC escrow on Base. Validates JSON Schema, value invariants, and LLM refusals before settling (`$0` charged on void). |
| **EIP-712 Policy Co-Signer** | `POST /v1/policy/cosign` | Non-custodial programmable spend/tax/drainer rules emitting verifiable EIP-712 `PolicyApproval` co-signatures. |
| **30-Day Watchtower** | `POST /v1/monitors` | Continuous cron diffs for proxy upgrades, sell-tax spikes, LP pulls, and Solana mint/freeze authorities. |
| **Prepaid Passes** | `POST /v1/pass/buy` | Self-serve `nc_live_...` Bearer keys (`$1–$100` Base USDC or card checkout). |

Try it interactively: **[nullclear.dev/firewall](https://nullclear.dev/firewall)** · **[tryponcho.com/m/api.nullclear.dev](https://tryponcho.com/m/api.nullclear.dev)** · **[llms.txt](https://nullclear.dev/llms.txt)** · **[Live Telemetry](https://nullclear.dev/history)**

---

## Companion Starter Example: NullClear × CLOB Radar Pre-Trade Gate
Run a zero-cost dry-run combining NullClear pre-sign safety with CLOB Radar Polymarket spread/toxicity telemetry:
```bash
node examples/clobradar-nullclear-gate/gate.mjs --sample
```
See [`examples/clobradar-nullclear-gate/README.md`](./examples/clobradar-nullclear-gate/README.md).

---

## Architecture Overview

```
  Buyer Agent (CLI / MCP / AgentKit / ElizaOS)
           │
           ├── 1. Pre-Sign Check ──► POST /v1/guard  (or /mcp/guard)
           │                         └─ EXECUTE_SAFE | ABORT_DRAINER_APPROVAL | ABORT_CRITICAL_TRAP
           │
           └── 2. x402 API Call  ──► POST /v1/clear  (Deferred EIP-3009 Escrow)
                                     ├─ Valid schema & no refusal ──► Settle USDC on Base + Receipt
                                     └─ 5xx / empty / refusal     ──► VOID ($0.00 charged)
```

---

## Monorepo Packages

| Package | Path | Description |
|---|---|---|
| [`@nullclear/mcp`](./packages/mcp-server) | `packages/mcp-server` | MCP server (`v1.7.0`, STDIO + Streamable HTTP) and safe `fetch` / `scan` / `guard` CLI exposing **14 tools** + vertical MCP surfaces. |
| [`@nullclear/worker-arbiter`](./packages/worker-arbiter) | `packages/worker-arbiter` | Cloudflare Worker Hono API powering `/v1/guard`, `/v1/clear`, `/rpc/*`, `/v1/policy/*`, `/v1/monitors`, `/mcp/*`, `/a2a`, and `/llms.txt`. |
| [`@nullclear/x402-arbiter`](./packages/x402-arbiter) | `packages/x402-arbiter` | TypeScript SDK (`v1.7.0`) providing `NullClearClient`, `createNullClearFetch`, `createNullClearRpcUrl`, and `createNullClearPassClient`. |
| [`@nullclear/agentkit`](./packages/agentkit) | `packages/agentkit` | Coinbase AgentKit `ActionProvider` (`nullclearActionProvider`, `v1.1.0`) for 7-chain pre-execution protection. |
| [`@nullclear/plugin-eliza`](./packages/plugin-eliza) | `packages/plugin-eliza` | ElizaOS 7-chain firewall plugin (`v1.1.0`). |
| [`@nullclear/shared`](./packages/shared) | `packages/shared` | Shared CAIP-2 configs, ERC-8004 ABIs, x402 v2 types, and EIP-712 schemas. |
| [`@nullclear/e2e-simulator`](./packages/e2e-simulator) | `packages/e2e-simulator` | Local simulator testing honest sellers, hallucination voids, 500 crashes, and Sybil detection. |

---

## Separate Consumer Vertical: Polymarket Copy-Tax Auditor (`nullclear.com`)

For prediction-market traders rather than smart-contract/agent builders, NullClear also powers **[nullclear.com](https://nullclear.com)** using the same non-custodial Policy Co-Signer engine:
- **Copy-Tax Calculator (`/calculator`):** 2026 category taker fees, fill-delay slippage, and Taker vs. `postOnly` Maker comparison.
- **Whale Leaderboard & Auditor (`/leaderboard`, `/whale/[address]`):** Ranked by Net Copier PnL with `A`–`F` Copyability Grades.
- **Paper & Guarded CLOB V2 Terminal (`/terminal`, `/live`):** Verifiable receipts at `https://nullclear.dev/receipt/[id]`.

---

## Local Development

```bash
pnpm install
pnpm build
pnpm test
```

## License & Contact
- **License:** MIT ([`LICENSE`](./LICENSE))
- **Operations & Security:** `ops@nullclear.dev`
