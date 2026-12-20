import { POLY_FONTS_HEAD, POLY_SHELL_CSS, renderPolyFooter, renderPolyHeader } from "./poly-shell.js";
import {
  CANONICAL_COM_ORIGIN,
  buildBreadcrumbSchema,
  buildOrganizationEntity,
  renderPageJumpNav,
  renderSeoHeadTags
} from "./seo.js";

export function renderPolyAboutHtml(): string {
  const title = "About, Operator & Security Architecture | NullClear";
  const description =
    "Who operates NullClear, how non-custodial Polymarket pre-trade checks work, what is never signed, and our 2026 Polymarket fee methodology.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildOrganizationEntity(CANONICAL_COM_ORIGIN),
      {
        "@type": "AboutPage",
        name: title,
        description,
        url: `${CANONICAL_COM_ORIGIN}/about`,
        mainEntity: { "@id": `${CANONICAL_COM_ORIGIN}/#organization` }
      },
      buildBreadcrumbSchema([
        { name: "NullClear Poly", url: `${CANONICAL_COM_ORIGIN}/` },
        { name: "About & Security", url: `${CANONICAL_COM_ORIGIN}/about` }
      ])
    ]
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${renderSeoHeadTags({
    title,
    description,
    canonicalUrl: `${CANONICAL_COM_ORIGIN}/about`,
    jsonLd
  })}
  ${POLY_FONTS_HEAD}
  <style>${POLY_SHELL_CSS}
    .about-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 28px; margin-bottom: 20px; }
    .about-card h2 { font-size: 20px; margin-bottom: 12px; color: var(--text); }
    .about-card p, .about-card li { color: var(--muted); font-size: 14.5px; line-height: 1.65; }
    .about-card ul { padding-left: 20px; margin-top: 8px; display: flex; flex-direction: column; gap: 8px; }
    .kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-top: 14px; }
    .kv-box { background: rgba(255,255,255,0.02); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    .kv-label { font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--dim); margin-bottom: 4px; }
    .kv-val { font-size: 14px; color: var(--text); font-weight: 600; }
  </style>
</head>
<body>
  ${renderPolyHeader("home")}
  <main class="container" style="padding-top:44px;padding-bottom:32px;max-width:880px;">
    <div style="margin-bottom:28px;">
      <span class="pill pill-safe" style="margin-bottom:12px;">TRANSPARENCY &amp; ZERO CUSTODY</span>
      <h1 style="font-size:34px;line-height:1.18;margin-bottom:12px;">Operator, Custody &amp; Security Architecture</h1>
      <p style="color:var(--muted);font-size:16px;max-width:720px;">
        Plain-English disclosure of who runs NullClear, what permissions the Polymarket tools use (and never ask for), and how our fee and slippage math works.
      </p>
    </div>

    ${renderPageJumpNav(
      [
        { id: "operator", label: "Operator" },
        { id: "custody", label: "Zero Custody" },
        { id: "methodology", label: "2026 Fee Methodology" },
        { id: "disclosure", label: "Risk Disclosure" }
      ],
      "poly"
    )}

    <section id="operator" class="about-card scroll-mt-24">
      <h2>1. Who Operates NullClear</h2>
      <p>
        NullClear (<code class="mono">nullclear.com</code> and <code class="mono">nullclear.dev</code>) is built and operated independently by <strong>Mithqal Alfayez</strong>. The core protocol, Polymarket fee engine, and local copy-runner are open source on GitHub for independent inspection.
      </p>
      <div class="kv-grid">
        <div class="kv-box">
          <div class="kv-label">Founder &amp; Operator</div>
          <div class="kv-val">Mithqal Alfayez</div>
        </div>
        <div class="kv-box">
          <div class="kv-label">Contact / Security</div>
          <div class="kv-val"><a href="mailto:ops@nullclear.dev" style="color:var(--emerald);">ops@nullclear.dev</a></div>
        </div>
        <div class="kv-box">
          <div class="kv-label">GitHub (Open Source)</div>
          <div class="kv-val"><a href="https://github.com/Nullclear-Protocol/nullclear" target="_blank" rel="noopener" style="color:var(--cyan);">Nullclear-Protocol/nullclear &#8599;</a></div>
        </div>
        <div class="kv-box">
          <div class="kv-label">Founder Profiles</div>
          <div class="kv-val">
            <a href="https://github.com/mithgalalfayez" target="_blank" rel="noopener" style="color:var(--cyan);">GitHub</a> &middot;
            <a href="https://x.com/MithgalF" target="_blank" rel="noopener" style="color:var(--cyan);">@MithgalF</a>
          </div>
        </div>
      </div>
    </section>

    <section id="custody" class="about-card scroll-mt-24">
      <h2>2. Wallet Connection, Signing &amp; Custody (What Users Hand Over)</h2>
      <ul>
        <li><strong>Free analytics &amp; Paper Mode (<code class="mono">/leaderboard</code>, <code class="mono">/whale/:address</code>, <code class="mono">/calculator</code>, <code class="mono">/live</code>, <code class="mono">/terminal</code>):</strong> Require <strong>zero wallet connection, zero login, and zero message signing</strong>. Anyone can paste a public Polygon address or simulate trades without connecting a wallet.</li>
        <li><strong>Never custodial — zero keys or Polymarket API credentials on our servers:</strong> NullClear <strong>never</strong> asks for, accepts, transmits, or stores user private keys, seed phrases, or Polymarket CLOB API secrets.</li>
        <li><strong>Does NullClear place orders on your behalf?</strong> <strong>No.</strong> NullClear's server only evaluates candidate trades against your risk limits (max order size, daily spend cap, max slippage, max fee drag, category allow/block list) and returns a signed off-chain <em>PolicyApproval</em> verdict + public audit receipt (<code class="mono">nullclear.dev/receipt/&lt;id&gt;</code>). Any live order submission is signed and broadcast locally by the trader's own wallet or local script (<code class="mono">scripts/poly-copy-runner.ts</code>) directly to Polymarket CLOB V2.</li>
        <li><strong>Optional wallet tag:</strong> Supplying your public <code class="mono">0x...</code> address is optional and is only used to bind your saved policy limits and tag your public verification receipts.</li>
      </ul>
    </section>

    <section id="methodology" class="about-card scroll-mt-24">
      <h2>3. 2026 Polymarket Fee &amp; Slippage Audit Methodology</h2>
      <ul>
        <li><strong>Live metadata first:</strong> Whenever Polymarket's live CLOB / Gamma API returns an explicit market <code class="mono">fee_rate</code>, NullClear uses that exact live rate.</li>
        <li><strong>Category fallback table:</strong> When market-level fee metadata is absent, NullClear applies Polymarket's Nov 2026 International schedule: <strong>5% (<code class="mono">0.05</code>)</strong> for Sports, Short-Term Crypto (5m/15m), Elections, Finance, Tech, Combos, and <strong>Other / General</strong>; <strong>1% (<code class="mono">0.01</code>)</strong> for non-election Politics, standard Crypto, Economics, Culture, Weather, and Mentions; <strong>0% (<code class="mono">0.00</code>)</strong> for Geopolitics.</li>
        <li><strong>Volume &amp; PnL parity:</strong> Whale copyability audits pull period-matched official PnL and volume from Polymarket Data API V2 (<code class="mono">/v2/leaderboard</code>) and apply fee + fill-delay slippage scenarios (<code class="mono">0.5&cent;</code>, <code class="mono">1.0&cent;</code>, <code class="mono">2.0&cent;</code>) across that full scaled volume.</li>
      </ul>
    </section>

    <section id="disclosure" class="about-card scroll-mt-24">
      <h2>4. Terms &amp; Risk Disclosure</h2>
      <p>
        NullClear is an independent analytics and pre-trade risk-check software tool. Nothing on <code class="mono">nullclear.com</code> or <code class="mono">nullclear.dev</code> is financial, investment, or legal advice. Prediction market trading involves risk of loss. Live Polymarket International execution checks enforce Polymarket's published regional restrictions (including US, UK, France, and Ontario).
      </p>
    </section>
  </main>
  ${renderPolyFooter()}
</body>
</html>`;
}
