import { POLY_PASS_PLANS } from "@nullclear/shared";
import { getArbiterStore, type Env } from "../env.js";
import { PASS_TIERS } from "../middleware/pass-auth.js";
import { BAZAAR_RESOURCE_METADATA } from "../routes/bazaar-metadata.js";
import { CLAUDE_AGENTS_MD_RULE_SNIPPET } from "../routes/forensics.js";
import { MCP_TOOLS } from "../routes/mcp-http.js";
import { CARD_CHECKOUT_TIERS } from "../routes/passes.js";
import { getTrendingScans } from "./forensics-engine.js";

export const AI_SEARCH_CRAWLERS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "GPTBot",
  "ClaudeBot",
  "Claude-SearchBot",
  "anthropic-ai",
  "PerplexityBot",
  "Applebot-Extended",
  "Google-Extended",
  "DuckAssistBot"
] as const;

export const DEV_DISALLOW_PATHS = [
  "/v1/",
  "/api/",
  "/rpc/",
  "/g/",
  "/receipt/",
  "/deal/",
  "/partner/",
  "/http://",
  "/https://"
] as const;

export const COM_DISALLOW_PATHS = [
  "/api/",
  "/v1/",
  "/rpc/",
  "/g/",
  "/receipt/",
  "/deal/",
  "/partner/",
  "/http://",
  "/https://"
] as const;

export const LLMS_CACHE_CONTROL = "public, s-maxage=3600, stale-while-revalidate=86400";

function sanitizeNoEmDash(input: string): string {
  return String(input || "").replace(/\u2014|\u2013/g, "-");
}

function renderBotBlock(userAgent: string, disallowPaths: readonly string[]): string {
  const lines = [`User-agent: ${userAgent}`, "Allow: /"];
  for (const path of disallowPaths) {
    lines.push(`Disallow: ${path}`);
  }
  return lines.join("\n");
}

/**
 * Generates robots.txt for either nullclear.dev or nullclear.com with
 * identical Disallow rules repeated inside User-agent: * and all 10 AI crawlers.
 */
export function buildRobotsTxt(domain: "nullclear.dev" | "nullclear.com"): string {
  const disallowPaths = domain === "nullclear.dev" ? DEV_DISALLOW_PATHS : COM_DISALLOW_PATHS;
  const blocks = [
    renderBotBlock("*", disallowPaths),
    ...AI_SEARCH_CRAWLERS.map((bot) => renderBotBlock(bot, disallowPaths))
  ];

  const footer =
    domain === "nullclear.dev"
      ? [
          `Sitemap: https://nullclear.dev/sitemap.xml`,
          `Host: https://nullclear.dev`,
          `# LLM documentation and API schemas:`,
          `# https://nullclear.dev/llms.txt`,
          `# https://nullclear.dev/llms-full.txt`,
          `# https://api.nullclear.dev/openapi.json`
        ].join("\n")
      : [`Sitemap: https://nullclear.com/sitemap.xml`, `Host: https://nullclear.com`].join("\n");

  return `${blocks.join("\n\n")}\n\n${footer}\n`;
}

function formatPassTiersOneLiners(): string[] {
  return Object.values(PASS_TIERS).map(
    (t) =>
      `- \`${t.id}\` ($${t.priceUsdc} USDC / ${t.credits.toLocaleString("en-US")} credits, $${t.effectiveCostPerCreditUsdc}/credit): \`POST https://api.nullclear.dev/v1/pass/buy\` (${sanitizeNoEmDash(t.label)})`
  );
}

function formatCardCheckoutTiersOneLiners(): string[] {
  return Object.values(CARD_CHECKOUT_TIERS).map(
    (t) =>
      `- \`${t.id}\` ($${t.priceUsd} USD / ${t.credits.toLocaleString("en-US")} credits): \`POST https://api.nullclear.dev/v1/pass/checkout\` (${sanitizeNoEmDash(t.label)})`
  );
}

function formatPolyPlansOneLiners(): string[] {
  return Object.values(POLY_PASS_PLANS).map(
    (p) =>
      `- \`${p.id}\` ($${p.priceUsdc} USDC / ${p.durationDays} days): ${sanitizeNoEmDash(p.name)} - ${sanitizeNoEmDash(p.tagline)}`
  );
}

function formatMcpToolsSummary(): string[] {
  return MCP_TOOLS.map((t) => {
    const desc = sanitizeNoEmDash(t.description || "").split(".")[0]?.trim() || "NullClear MCP tool";
    return `- \`${t.name}\`: ${desc}.`;
  });
}

function formatBazaarCatalogLines(): string[] {
  const pricingByPath: Record<string, string> = {
    "/v1/bazaar/market-oracle": "GET | $0.01 USDC",
    "/v1/bazaar/token-security": "GET | $0.005 USDC",
    "/v1/bazaar/token-verdict": "GET | $0.005 USDC",
    "/v1/bazaar/scan-batch": "POST | $0.025 USDC (up to 15 tokens)",
    "/v1/bazaar/wallet-risk": "GET | $0.01 USDC",
    "/v1/bazaar/verified-fetch": "POST | $0.01 USDC",
    "/v1/bazaar/audit": "GET | $0.01 USDC",
    "/v1/bazaar/verify": "POST | $0.01 USDC",
    "/v1/bazaar/guard": "POST | $0.005 USDC",
    "/v1/bazaar/inspect": "GET | $0.005 USDC",
    "/v1/bazaar/due-diligence": "POST | $0.10 USDC",
    "/v1/bazaar/buy-pass": "POST | $1.00-$100.00 USDC",
    "/v1/pass/buy": "POST | $1.00-$100.00 USDC",
    "/v1/policy/cosign": "POST | $0.02 USDC (2 credits)",
    "/v1/monitors": "POST | $1.00 USDC (50 credits)"
  };

  return Object.entries(BAZAAR_RESOURCE_METADATA).map(([path, meta]) => {
    const pricing = pricingByPath[path] || "HTTP 402 x402";
    return `- **${sanitizeNoEmDash(meta.serviceName)}** (\`https://api.nullclear.dev${path}\`): ${pricing} | tool \`${meta.toolName}\` | tags: ${meta.tags.join(", ")}`;
  });
}

/**
 * Generates concise /llms.txt index grounded in live worker config & catalogs.
 */
export function buildLlmsTxt(): string {
  const passLines = formatPassTiersOneLiners().join("\n");
  const cardLines = formatCardCheckoutTiersOneLiners().join("\n");
  const polyPlanRange = Object.values(POLY_PASS_PLANS).map((p) => p.priceUsdc);
  const polyMin = Math.min(...polyPlanRange);
  const polyMax = Math.max(...polyPlanRange);
  const mcpToolNames = MCP_TOOLS.map((t) => `\`${t.name}\``).join(", ");

  const text = `# NullClear Protocol for Autonomous AI Agents - Pre-Execution Security Firewall & x402 Clearinghouse

> NullClear is a zero-registration, non-custodial 7-chain on-chain forensics firewall, guarded JSON-RPC safety rail, and EIP-3009 x402 schema-escrow clearinghouse for autonomous AI agents and crypto traders. Free access includes 10 calls/day/IP with zero API key, backed by $1-$100 prepaid passes and $0.005-$0.10 USDC pay-per-call x402 settlement on Base.

NullClear is a non-custodial security and clearing protocol operating across Base (8453), Ethereum (1), Arbitrum (42161), Optimism (10), Polygon (137), BSC (56), and Solana. It is not a custodial wallet, centralized exchange, or investment advisor: users and agents retain full custody of private keys and signed EIP-3009 authorizations, and failed or refused x402 calls are voided with $0.00 charged. Official operations contact: ops@nullclear.dev.

## Full Data Feed
- Complete API schemas, MCP tool specs, Bazaar catalog, Prepaid/Card/Polymarket pass matrices, SafePay verticals, live D1 gateways, and FAQs: https://nullclear.dev/llms-full.txt

## Core Endpoints, Tools & Products

### Pre-Execution Firewall & Forensics (10 Free Calls/Day/IP, Zero API Key)
- \`POST https://api.nullclear.dev/v1/guard\` - 1-call pre-sign guard: nested Multicall3/Universal Router/Safe decode, EIP-712 Permit audit, Solana wire tx, stateful simulation, and touched-token honeypot scan (<400 tokens).
- \`GET https://api.nullclear.dev/v1/scan/:chain/:address\` - 7-chain token security, honeypot, buy/sell tax, proxy resolution, and Solana Token-2022 extension audit.
- \`GET https://api.nullclear.dev/v1/inspect/:chain/:address\` - Bytecode CFG risk disassembler, EIP-1967/1822/Beacon/Diamond/Safe proxy reader, and Sourcify v2 + OpenChain ABI extractor.
- \`POST https://api.nullclear.dev/v1/decode\` - Universal nested calldata, EIP-712, Solana wire, and custom revert hex decoder.
- \`POST https://api.nullclear.dev/v1/simulate\` - Stateful EVM \`eth_simulateV1\` and Solana \`simulateTransaction\` pre-flight simulator returning \`recommendedAgentAction\`.
- \`GET https://api.nullclear.dev/v1/bazaar/token-verdict\` - $0.005 USDC 7-chain A-F token grade, one-line verdict, and SVG card at \`/v1/verdict-card/:chain/:address\`.
- \`GET https://nullclear.com/scan/:chain/:address\` - Free public HTML/Markdown token scorecard (pass \`Accept: text/markdown\` for <300-token Markdown).

### Prepaid Passes, Guarded RPC, Policy Co-Signer & Watchtower
${passLines}
${cardLines}
- \`POST https://api.nullclear.dev/rpc/:chain/:apiKey\` - Drop-in Guarded JSON-RPC (0-credit reads, 2 credits/broadcast; blocks drainers, honeypots, and reverts before mempool).
- \`POST https://api.nullclear.dev/v1/policy/cosign\` - Non-custodial EIP-712 \`PolicyApproval\` co-signer enforcing spend/tax/drainer invariants ($0.02 USDC / 2 credits).
- \`POST https://api.nullclear.dev/v1/monitors\` - 30-day continuous Watchtower monitor for proxy upgrades, tax spikes, LP pulls, and Solana mint/freeze hooks ($1.00 USDC / 50 credits).

### x402 Schema-Escrow Clearinghouse & MCP Servers
- \`POST https://api.nullclear.dev/v1/clear\` (alias \`/v1/escrow\`) - Deferred EIP-3009 x402 escrow with JSON Schema Draft-07, numeric/staleness invariants, LLM refusal guard, and multi-seller failover (50 bps / 0.5% fee on settled calls; $0 charged on void).
- \`https://api.nullclear.dev/mcp\` (\`npx -y @nullclear/mcp@latest\`) - Full remote HTTP & stdio MCP server exposing ${MCP_TOOLS.length} tools: ${mcpToolNames}.
- **Low-Context Vertical MCP Surfaces** (70-78% smaller tool schemas for focused agents):
  - \`https://api.nullclear.dev/mcp/guard\` (3 tools: pre-sign firewall, decode, simulate)
  - \`https://api.nullclear.dev/mcp/scan\` (3 tools: 7-chain scan, inspect proxy/ABI, paid Bazaar audit)
  - \`https://api.nullclear.dev/mcp/escrow\` (4 tools: x402 schema escrow, wallet risk, ERC-8004 reputation, KYA mandate)
- **Zero-Auth Schema Previews (\`?sample=1\`)**: Append \`?sample=1\` to any paid GET endpoint (\`/v1/bazaar/guard?sample=1\`, \`/v1/bazaar/token-security?sample=1\`, \`/v1/bazaar/token-verdict?sample=1\`, \`/v1/bazaar/inspect?sample=1\`, \`/v1/bazaar/due-diligence?sample=1\`, \`/v1/bazaar/wallet-risk?sample=1\`, \`/v1/bazaar/market-oracle?sample=1\`) to inspect exact JSON output schemas before paying.
- **Interactive x402 Playground**: \`https://tryponcho.com/m/api.nullclear.dev\`.

## Canonical Web Hubs & Pricing Summary
- **Developer Portal (nullclear.dev)**: \`https://nullclear.dev/\` - Pre-Sign Firewall, EIP-712 Policy Co-Signer, and zero-key quickstart.
- **7-Chain Firewall & Guarded RPC**: \`https://nullclear.dev/firewall\` - 10 free calls/day/IP; SDKs for AgentKit and ElizaOS.
- **x402 Schema Clearinghouse**: \`https://nullclear.dev/x402\` - $0.005-$0.10 USDC pay-per-call or zero-loss EIP-3009 escrow.
- **Prepaid API Passes**: \`https://nullclear.dev/buy-pass\` - Base USDC ($1-$100) and Card checkout ($5-$100) for \`Bearer nc_live_...\` keys.
- **Live Telemetry & Leaderboard**: \`https://nullclear.dev/history\` and \`https://nullclear.dev/leaderboard\` - Real-time protocol invocations and verified agent rankings.
- **Polymarket Copy-Tax Auditor (nullclear.com)**: \`https://nullclear.com/\` - Free whale copy-tax audits, \`https://nullclear.com/calculator\`, \`https://nullclear.com/leaderboard\`, \`https://nullclear.com/live\`, and \`https://nullclear.com/terminal\`.
- **Polymarket USDC Passes & Partners**: \`https://nullclear.com/pricing\` ($${polyMin}-$${polyMax} Polygon/Base USDC) and \`https://nullclear.com/partners\` (50% lifetime rev-share).
- **NullClear SafePay Non-Custodial Escrow**: \`https://nullclear.com/safepay\` - 1.0% flat fee (0.75% over $10k) with vertical hubs at \`https://nullclear.com/for/freelancers\`, \`https://nullclear.com/for/data-brokers\`, \`https://nullclear.com/for/ai-bounties\`, and \`https://nullclear.com/for/otc-digital\`.

## How It Works
1. **Inspect or Simulate Before Signing**: Call \`/v1/guard\`, \`/v1/scan/:chain/:address\`, or connect \`https://api.nullclear.dev/mcp\` (10 free calls/day/IP, zero key) to receive a deterministic \`recommendedAgentAction\` (\`EXECUTE_SAFE\`, \`CAUTION_HIGH_RISK\`, \`ABORT_CRITICAL_TRAP\`, \`ABORT_DRAINER_APPROVAL\`, or \`ABORT_WILL_REVERT\`).
2. **Enforce at RPC or Policy Layer**: Route agent wallets through Guarded JSON-RPC (\`/rpc/:chain/:apiKey\`) or require an EIP-712 \`PolicyApproval\` co-signature (\`/v1/policy/cosign\`) using a \`nc_live_...\` Prepaid Pass.
3. **Clear x402 Payments Without Hallucination Loss**: Wrap upstream x402 API calls through \`/v1/clear\` so EIP-3009 authorizations settle only when JSON schema, value invariants, and refusal checks pass.

## Ecosystem Integrations
- **[CLOB Radar — Polymarket Liquidity Rewards, Toxicity & Cross-Venue Telemetry](https://clobradar.com/)**: Live book toxicity and liquidity-reward telemetry. [CLOB Radar x402 & MCP Docs (Base / Polygon / Solana USDC)](https://clobradar.com/developers/) · MCP: \`https://api.clobradar.com/mcp\`
- **[ARL Protocol](https://arlcoin.io)**: Post-delivery verification layer for AI agent work and payments on Base (staked validators re-check delivered work and sign verifiable verdicts). MCP: \`https://arlcoin.io/mcp\`

## Official Links & Contact
- **OpenAPI Spec**: https://nullclear.dev/openapi.json
- **AGENTS.md Directive**: https://nullclear.dev/agents.md
- **x402 Manifest**: https://api.nullclear.dev/.well-known/x402
- **Certified Reference Agent**: ERC-8004 Agent ID \`124595\` on Base (\`https://api.nullclear.dev/v1/score/8453/124595\`)
- **GitHub**: https://github.com/Nullclear-Protocol/nullclear
- **npm**: https://www.npmjs.com/package/@nullclear/mcp
- **Legal**: https://nullclear.dev/privacy and https://nullclear.dev/terms
- **Support & Operations**: ops@nullclear.dev (https://nullclear.dev/contact)
`;

  return sanitizeNoEmDash(text);
}

/**
 * Generates comprehensive /llms-full.txt deep citation feed from live config and D1 store.
 */
export async function buildLlmsFullTxt(env?: Env["Bindings"]): Promise<string> {
  const passLines = formatPassTiersOneLiners().join("\n");
  const cardLines = formatCardCheckoutTiersOneLiners().join("\n");
  const polyPlanLines = formatPolyPlansOneLiners().join("\n");
  const mcpToolLines = formatMcpToolsSummary().join("\n");
  const bazaarLines = formatBazaarCatalogLines().join("\n");

  let liveGatewaysSection = "";
  let liveTrendingSection = "";

  if (env) {
    try {
      const store = getArbiterStore(env);
      const [gateways, trending] = await Promise.all([
        store.listSellerGateways().catch(() => []),
        getTrendingScans(env, undefined, 10).catch(() => [])
      ]);

      if (gateways.length > 0) {
        const gwLines = gateways
          .slice(0, 20)
          .map(
            (gw) =>
              `- \`https://api.nullclear.dev/g/${gw.slug}\`: ${sanitizeNoEmDash(gw.description || gw.slug)} | ${gw.priceAtomic} atomic USDC | category: ${gw.category}`
          )
          .join("\n");
        liveGatewaysSection = `\n### Live Registered x402 Seller Gateways\n${gwLines}\n`;
      }

      if (trending.length > 0) {
        const trLines = trending
          .slice(0, 10)
          .map(
            (t) =>
              `- \`${t.chain}:${t.address}\`: https://nullclear.com/scan/${t.chain}/${t.address}`
          )
          .join("\n");
        liveTrendingSection = `\n### Recent Public Token Scorecards\n${trLines}\n`;
      }
    } catch {
      // Ignore optional D1/KV read failures in static/test contexts
    }
  }

  const text = `# NullClear Comprehensive Technical Specification & Agent Handbook (v2.2.0)

> NullClear is a zero-registration, non-custodial 7-chain on-chain forensics firewall, guarded JSON-RPC safety rail, and EIP-3009 x402 schema-escrow clearinghouse for autonomous AI agents and crypto traders.

## 1. Entity, Scope & Security Model
- **Protocol Name**: NullClear Protocol (Developer Portal: https://nullclear.dev, API: https://api.nullclear.dev, Consumer & Escrow Portal: https://nullclear.com)
- **What It Is**: Non-custodial pre-execution transaction firewall, bytecode/proxy inspector, calldata/revert decoder, EIP-712 policy co-signer, 30-day contract watchtower, x402 deferred schema-escrow clearinghouse, Polymarket copy-tax auditor, and SafePay deliverable escrow.
- **What It Is Not**: Not a custodial wallet, centralized exchange, or financial advisor. NullClear never holds user private keys and never settles failed or refused x402 authorizations.
- **Supported Chains**: Base (\`8453\`), Ethereum (\`1\`), Arbitrum (\`42161\`), Optimism (\`10\`), Polygon (\`137\`), BSC (\`56\`), and Solana.
- **Contact**: ops@nullclear.dev | GitHub: https://github.com/Nullclear-Protocol/nullclear | npm: https://www.npmjs.com/package/@nullclear/mcp

## 2. Complete API & Pricing Catalog

### Zero-Key Forensics & Decoder Endpoints (10 Free Calls/Day/IP)
- \`POST https://api.nullclear.dev/v1/guard\` - All-in-one pre-sign guard: unwraps nested Multicall3, Universal Router, and Safe calldata, audits EIP-712 Permits and Solana wire transactions, executes stateful \`eth_simulateV1\` / \`simulateTransaction\` asset diffs, and scans touched tokens.
- \`GET https://api.nullclear.dev/v1/scan/:chain/:address\` - Multi-oracle token security, buy/sell tax, LP lock, proxy resolution, and Solana Token-2022 audit (\`mintAuthority\`, \`freezeAuthority\`, \`permanentDelegate\`, \`transferFeeConfig\`). Cross-chain auto-detection probes alternate EVM chains if \`eth_getCode\` is \`0x\`.
- \`GET https://api.nullclear.dev/v1/inspect/:chain/:address\` - EIP-1967/1822/Beacon/Diamond/Safe proxy resolution, bytecode CFG risk disassembler, Sourcify v2 verification, and batch OpenChain selector extraction.
- \`POST https://api.nullclear.dev/v1/decode\` (and \`GET\`) - Decodes nested EVM calldata, EIP-712 typed data, Solana base64/base58 wire transactions, and custom revert hex.
- \`POST https://api.nullclear.dev/v1/simulate\` - Stateful pre-flight EVM and Solana transaction simulator returning \`recommendedAgentAction\`.
- \`GET https://nullclear.com/scan/:chain/:address\` - Free public scorecard. Send \`Accept: text/markdown\` for a <300-token Markdown forensic report.

### Prepaid Passes (Zero-Latency \`Bearer nc_live_...\` Keys)
Base USDC x402 passes (\`POST https://api.nullclear.dev/v1/pass/buy\`):
${passLines}

Hosted Card Checkout passes (\`POST https://api.nullclear.dev/v1/pass/checkout\`, UI at https://nullclear.dev/buy-pass):
${cardLines}

### Firewall Pro Suite
- **Drop-In Guarded JSON-RPC**: \`POST https://api.nullclear.dev/rpc/:chain/:apiKey\` - 0-credit read passthrough (<5ms KV auth); auto-blocks drainers, honeypots, and reverting broadcasts before mempool (2 credits/broadcast).
- **EIP-712 Policy Co-Signer**: \`POST https://api.nullclear.dev/v1/policy/register\` and \`POST https://api.nullclear.dev/v1/policy/cosign\` - Emits on-chain-verifiable \`PolicyApproval\` EIP-712 co-signatures only if spend, tax, and drainer invariants pass ($0.02 USDC / 2 credits).
- **Continuous Cron Watchtower**: \`POST https://api.nullclear.dev/v1/monitors\` - 30-day continuous monitoring for proxy upgrades, sell-tax spikes, LP pulls, and Solana mint/freeze hooks with signed webhooks ($1.00 USDC / 50 credits).

### x402 Bazaar Catalog (Pay-Per-Call on Base USDC or Prepaid Credits)
Optional sandbox trial on \`/v1/bazaar/*\` via \`x-nullclear-free-trial: true\` (10/day/IP); strict HTTP 402 by default.
${bazaarLines}
${liveGatewaysSection}
### Deferred x402 Schema-Escrow Clearinghouse
- **Execute Escrowed Call**: \`POST https://api.nullclear.dev/v1/clear\` (alias \`/v1/escrow\`) - Holds EIP-3009 \`TransferWithAuthorization\` until upstream response passes JSON Schema Draft-07, numeric/regex/staleness invariants, and canonical LLM refusal checks. Supports \`fallbacks: [...]\` multi-seller failover. Fee: 50 bps (0.5%) on settled calls; $0.00 charged on void.
- **EIP-3009 USDC Contracts**: Base Mainnet (\`8453\`): \`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\` | Base Sepolia (\`84532\`): \`0x036CbD53842c5426634e7929541eC2318f3dCF7e\`.
- **Certified Reference Agent**: ERC-8004 Agent ID \`124595\` on Base Mainnet (\`GET https://api.nullclear.dev/v1/score/8453/124595\`).

## 3. MCP Server Tools (\`@nullclear/mcp\` & \`https://api.nullclear.dev/mcp\`)
Install via \`npx -y @nullclear/mcp@latest\` or connect directly to \`https://api.nullclear.dev/mcp\`:
${mcpToolLines}

## 4. Polymarket Copy-Tax Auditor & SafePay Escrow (nullclear.com)
- **Polymarket Free Hubs**: \`https://nullclear.com/\`, \`https://nullclear.com/calculator\`, \`https://nullclear.com/leaderboard\`, \`https://nullclear.com/live\`, \`https://nullclear.com/terminal\`, \`https://nullclear.com/partners\` (50% lifetime rev-share).
- **Polymarket USDC Plans** (\`https://nullclear.com/pricing\`):
${polyPlanLines}
- **SafePay Non-Custodial Escrow**: \`https://nullclear.com/safepay\` (1.0% flat fee, 0.75% over $10k) with vertical pages at \`/for/freelancers\`, \`/for/data-brokers\`, \`/for/ai-bounties\`, and \`/for/otc-digital\`.
${liveTrendingSection}
## 5. Standard Agent Decision Actions
Every NullClear forensic endpoint returns \`recommendedAgentAction\`:
- \`EXECUTE_SAFE\`: Proceed autonomously.
- \`CAUTION_HIGH_RISK\`: Warn user; elevated tax, unverified ownership, or low liquidity.
- \`ABORT_CRITICAL_TRAP\`: Hard abort; honeypot, 100% tax, or blacklist logic detected.
- \`ABORT_DRAINER_APPROVAL\`: Hard abort; unlimited approval or \`setApprovalForAll\` to unverified address.
- \`ABORT_WILL_REVERT\`: Hard abort; pre-flight simulation reverted.

## 6. Copy-Paste \`CLAUDE.md\` / \`AGENTS.md\` Rule
\`\`\`markdown
${CLAUDE_AGENTS_MD_RULE_SNIPPET}
\`\`\`

## 7. Frequently Asked Questions (FAQ)
1. **Do I need an API key or wallet to start?**
   No. \`/v1/guard\`, \`/v1/scan\`, \`/v1/inspect\`, \`/v1/decode\`, \`/v1/simulate\`, and \`/mcp\` include 10 free requests/day/IP with zero registration or keys.
2. **What happens on request #11+?**
   NullClear returns HTTP 402 with x402 v2 EIP-3009 payment instructions ($0.005-$0.10 USDC on Base) or you can mint a Prepaid Pass (\`nc_live_...\`) starting at $1.00 USDC for 300 credits.
3. **Does NullClear ever take custody of funds or private keys?**
   No. All forensics, Guarded JSON-RPC, EIP-712 Policy Co-Signing, x402 clearing, and SafePay escrow flows are non-custodial.
4. **What happens if an upstream x402 seller hallucinates or refuses?**
   \`/v1/clear\` detects schema mismatches, out-of-bounds numbers, stale timestamps, and canonical LLM refusal strings, then voids the EIP-3009 authorization with $0.00 charged.
5. **Which blockchains are supported?**
   Base (\`8453\`), Ethereum (\`1\`), Arbitrum (\`42161\`), Optimism (\`10\`), Polygon (\`137\`), BSC (\`56\`), and Solana.
6. **Where are machine-readable specs published?**
   OpenAPI 3.1 at \`https://nullclear.dev/openapi.json\`, x402 manifest at \`https://api.nullclear.dev/.well-known/x402\`, agent card at \`https://nullclear.dev/.well-known/agent-card.json\`, and MCP server card at \`https://nullclear.dev/.well-known/mcp.json\`.
7. **How do I contact NullClear operations?**
   Email \`ops@nullclear.dev\` or visit \`https://nullclear.dev/contact\`.
`;

  return sanitizeNoEmDash(text);
}
