import type { PartnerDashboardReport } from "../services/poly-partners.js";
import {
  POLY_FONTS_HEAD,
  POLY_SHELL_CSS,
  escapeHtml,
  renderPolyFooter,
  renderPolyHeader
} from "./poly-shell.js";
import {
  CANONICAL_COM_ORIGIN,
  buildBreadcrumbSchema,
  buildFaqSchema,
  renderFaqSection,
  renderPageJumpNav,
  renderSeoHeadTags,
  type FaqItem
} from "./seo.js";

const PARTNERS_FAQS: FaqItem[] = [
  {
    question: "How much does the NullClear Poly Partner Program pay?",
    answer:
      "Approved partners earn 50% lifetime USDC revenue share on Polygon or Base: $19.50 per Starter 30d pass, $49.50 per Starter 90d or Pro 30d pass, and $124.50 per Pro 90d pass."
  },
  {
    question: "Does NullClear compete with alert apps or Discord whale bots?",
    answer:
      "No. NullClear does not sell push-alert feeds. Your users keep using your alerts for signal discovery and click deep links (?ref=your_handle) to check Copy-Tax and run guarded execution."
  },
  {
    question: "How does attribution and self-referral protection work?",
    answer:
      "First-touch ?ref= attribution sets a 90-day cookie and local storage tag, while partner handles are whitelisted and checked against payout wallets to block self-referral abuse."
  }
];

export function renderPolyPartnersHtml(): string {
  const title = "Polymarket Partner Program (50% USDC) | NullClear";
  const description =
    "Earn 50% lifetime Polygon or Base USDC rev-share ($19.50-$124.50 per pass) for Polymarket alert apps, Discord bots, and analysts. Zero conflict.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Service",
        name: "NullClear Poly Partner Program (50% Lifetime USDC Rev-Share)",
        description,
        url: `${CANONICAL_COM_ORIGIN}/partners`,
        provider: { "@id": `${CANONICAL_COM_ORIGIN}/#organization` }
      },
      buildBreadcrumbSchema([
        { name: "NullClear Poly", url: `${CANONICAL_COM_ORIGIN}/` },
        { name: "Partner Program", url: `${CANONICAL_COM_ORIGIN}/partners` }
      ]),
      buildFaqSchema(PARTNERS_FAQS)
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
    canonicalUrl: `${CANONICAL_COM_ORIGIN}/partners`,
    jsonLd
  })}
  ${POLY_FONTS_HEAD}
  <style>
    ${POLY_SHELL_CSS}
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 24px; }
    .split-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 24px; }
    @media (max-width: 860px) {
      .grid-3, .split-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  ${renderPolyHeader("partners")}

  <main class="container" style="padding-top:38px;">
    <div style="max-width:820px;">
      <div class="eyebrow">ZERO-CONFLICT PARTNER PROGRAM &middot; 50% LIFETIME USDC REV-SHARE</div>
      <h1 style="font-size:clamp(28px,4vw,44px);font-weight:800;letter-spacing:-0.03em;margin-top:8px;line-height:1.1;">
        You Own the Whale Signal. We Guard Execution &amp; Pay You 50% in USDC Forever.
      </h1>
      <p style="color:var(--muted);font-size:15.5px;margin-top:12px;line-height:1.6;">
        Built specifically for <strong>Polymarket alert apps, Discord whale bots, X analysts, and open-source tool builders</strong>. NullClear does not sell a competing push-alert app—we give your users Copy-Tax forensics and non-custodial execution guardrails, and split every 30-day or 90-day pass 50/50 on Polygon or Base.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px;">
        <a href="mailto:ops@nullclear.dev?subject=NullClear%20Poly%20Partner%20Whitelist" class="btn btn-primary">Request Approved Partner Handle &rarr;</a>
        <a href="/partner/nullclear_demo" class="btn btn-secondary">Inspect Live Demo Dashboard</a>
        <a href="/leaderboard" class="btn btn-secondary">Test Whale Leaderboard</a>
      </div>
    </div>

    ${renderPageJumpNav(
      [
        { id: "program", label: "50% USDC Program" },
        { id: "calculator", label: "Earnings Estimator" },
        { id: "integration", label: "Deep-Link Preview" },
        { id: "faq", label: "FAQ" }
      ],
      "poly"
    )}

    <div id="program" class="grid-3 scroll-mt-24">
      <div class="card">
        <div class="pill pill-safe" style="margin-bottom:10px;">ZERO CHANNEL CONFLICT</div>
        <h2 style="font-size:17px;font-weight:700;margin-bottom:6px;">Complementary to Alert Apps</h2>
        <p style="font-size:13.5px;color:var(--muted);">
          Your users keep using your Discord bot, iOS app, or dashboard for discovery. Drop a deep link (<span class="mono">/whale/0x...?ref=you</span>) next to any alert so users can verify Nov 2026 Copy-Tax and execute safely.
        </p>
      </div>
      <div class="card">
        <div class="pill pill-info" style="margin-bottom:10px;">UP TO $124.50 PER PASS</div>
        <h2 style="font-size:17px;font-weight:700;margin-bottom:6px;">30-Day &amp; 90-Day USDC Passes</h2>
        <p style="font-size:13.5px;color:var(--muted);">
          Earn <strong>$19.50–$49.50</strong> per Starter pass and <strong>$49.50–$124.50</strong> per Pro pass. 90-day passes eliminate monthly manual renewal drop-off and pay larger upfront USDC cuts.
        </p>
      </div>
      <div class="card">
        <div class="pill pill-warn" style="margin-bottom:10px;">WHITELISTED &amp; VERIFIABLE</div>
        <h2 style="font-size:17px;font-weight:700;margin-bottom:6px;">Weekly On-Chain Sweeps</h2>
        <p style="font-size:13.5px;color:var(--muted);">
          Approved partner handles are protected against self-referral abuse. Earnings clear a transparent 7-day verification window and sweep weekly in Polygon or Base USDC ($25 min) with public tx hashes.
        </p>
      </div>
    </div>

    <!-- Interactive Earnings Calculator + Deep Link Preview -->
    <div class="split-2">
      <div id="calculator" class="card scroll-mt-24">
        <div class="eyebrow">50% LIFETIME REV-SHARE CALCULATOR</div>
        <h2 style="font-size:19px;font-weight:800;margin:4px 0 14px;">Estimate Your Recurring USDC Payout</h2>

        <div style="margin-bottom:14px;">
          <label style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-bottom:6px;">
            <span>Referred Active Pro Users ($99/30d &rarr; $49.50/mo)</span>
            <strong id="calcProVal" class="mono" style="color:var(--emerald);">25 users</strong>
          </label>
          <input id="calcPro" type="range" min="0" max="200" step="5" value="25" style="width:100%;accent-color:#10B981;" oninput="recalcPartner()" />
        </div>

        <div style="margin-bottom:16px;">
          <label style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-bottom:6px;">
            <span>Referred Active Starter Users ($39/30d &rarr; $19.50/mo)</span>
            <strong id="calcStarterVal" class="mono" style="color:var(--cyan);">30 users</strong>
          </label>
          <input id="calcStarter" type="range" min="0" max="300" step="5" value="30" style="width:100%;accent-color:#38BDF8;" oninput="recalcPartner()" />
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="card-muted" style="border-color:var(--emerald-border);">
            <div class="mono" style="font-size:11px;color:var(--dim);">EST. MONTHLY USDC</div>
            <div id="outMonthlyUsdc" class="mono" style="font-size:28px;font-weight:800;color:var(--emerald);margin-top:4px;">$1,822</div>
          </div>
          <div class="card-muted">
            <div class="mono" style="font-size:11px;color:var(--dim);">EST. ANNUALIZED USDC</div>
            <div id="outAnnualUsdc" class="mono" style="font-size:28px;font-weight:800;margin-top:4px;">$21,870</div>
          </div>
        </div>
      </div>

      <div id="integration" class="card scroll-mt-24">
        <div class="eyebrow">1-LINE INTEGRATION FOR DISCORD, X &amp; GITHUB</div>
        <h2 style="font-size:19px;font-weight:800;margin:4px 0 12px;">Preview Your Partner Deep Links</h2>
        <div style="margin-bottom:12px;">
          <label style="font-size:12px;color:var(--muted);display:block;margin-bottom:5px;">Try any handle:</label>
          <input id="previewHandle" class="input" value="your_handle" oninput="updateLinks()" />
        </div>
        <div class="card-muted mono" style="font-size:11.5px;display:flex;flex-direction:column;gap:8px;word-break:break-all;">
          <div><span style="color:var(--dim);">Whale Audit Embed:</span><br/><span id="lnkWhale" style="color:var(--emerald);"></span></div>
          <div><span style="color:var(--dim);">C-Score Leaderboard:</span><br/><span id="lnkLb" style="color:var(--cyan);"></span></div>
          <div><span style="color:var(--dim);">Guarded Terminal:</span><br/><span id="lnkTerm" style="color:var(--text);"></span></div>
          <div><span style="color:var(--dim);">Your Live Dashboard:</span><br/><span id="lnkDash" style="color:var(--amber);"></span></div>
        </div>
      </div>
    </div>

    <section id="ecosystem" class="card scroll-mt-24" style="margin-top:24px;">
      <div class="eyebrow">ECOSYSTEM &amp; MUTUAL INTEGRATIONS</div>
      <h2 style="font-size:20px;font-weight:800;margin:4px 0 8px;">Complementary Agent &amp; Polymarket Infrastructure</h2>
      <p style="color:var(--muted);font-size:14px;margin-bottom:16px;">
        Independent protocols and telemetry tools that pair cleanly with NullClear's non-custodial pre-sign guardrails.
      </p>
      <div class="split-2" style="margin-top:0;">
        <div class="card-muted">
          <div style="font-weight:700;font-size:15px;">
            <a href="https://clobradar.com/" target="_blank" rel="noopener" style="color:var(--emerald);text-decoration:none;">CLOB Radar &mdash; Polymarket Liquidity Rewards, Toxicity &amp; Cross-Venue Telemetry &#8599;</a>
          </div>
          <p style="color:var(--muted);font-size:13px;line-height:1.55;margin-top:6px;">
            Live Polymarket liquidity-reward analytics, 5-level book toxicity metrics, and cross-venue telemetry. Pairs with NullClear's Copy-Tax audits and pre-trade guardrails.
          </p>
          <div class="mono" style="font-size:11.5px;margin-top:8px;">
            <a href="https://clobradar.com/developers/" target="_blank" rel="noopener" style="color:var(--cyan);">CLOB Radar x402 &amp; MCP Docs (Base / Polygon / Solana USDC) &#8599;</a>
          </div>
        </div>
        <div class="card-muted">
          <div style="font-weight:700;font-size:15px;">
            <a href="https://arlcoin.io" target="_blank" rel="noopener" style="color:var(--emerald);text-decoration:none;">ARL Protocol &#8599;</a>
          </div>
          <p style="color:var(--muted);font-size:13px;line-height:1.55;margin-top:6px;">
            Verification layer for AI agent work and payments on Base. Staked validators re-check delivered work and sign a verdict anyone can verify; payment follows the proof. Open source, with an MCP server agents can call before money moves.
          </p>
          <div class="mono" style="font-size:11.5px;margin-top:8px;">
            <a href="https://arlcoin.io/mcp" target="_blank" rel="noopener" style="color:var(--cyan);">MCP: https://arlcoin.io/mcp &#8599;</a>
          </div>
        </div>
      </div>
    </section>

    ${renderFaqSection(PARTNERS_FAQS, { eyebrow: "PARTNER FAQ", heading: "Frequently Asked Questions", variant: "poly" })}
  </main>

  ${renderPolyFooter()}

  <script>
    function recalcPartner() {
      const pro = Number(document.getElementById('calcPro').value) || 0;
      const st = Number(document.getElementById('calcStarter').value) || 0;
      document.getElementById('calcProVal').textContent = pro + ' users';
      document.getElementById('calcStarterVal').textContent = st + ' users';
      const monthly = pro * 49.5 + st * 19.5;
      document.getElementById('outMonthlyUsdc').textContent = '$' + Math.round(monthly).toLocaleString();
      document.getElementById('outAnnualUsdc').textContent = '$' + Math.round(monthly * 12).toLocaleString();
    }
    function updateLinks() {
      const raw = (document.getElementById('previewHandle').value || 'your_handle').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'your_handle';
      document.getElementById('lnkWhale').textContent = 'https://nullclear.com/whale/0x9d84ce0306f8551e02efef1680475fc0f1dc1344?ref=' + raw;
      document.getElementById('lnkLb').textContent = 'https://nullclear.com/leaderboard?ref=' + raw;
      document.getElementById('lnkTerm').textContent = 'https://nullclear.com/terminal?ref=' + raw;
      document.getElementById('lnkDash').textContent = 'https://nullclear.com/partner/' + raw;
    }
    recalcPartner();
    updateLinks();
  </script>
</body>
</html>`;
}

export function renderPolyPartnerDashboardHtml(report: PartnerDashboardReport): string {
  const { partner, stats, links, recentPasses } = report;
  const explorerBase =
    partner.payoutChain === "base" ? "https://basescan.org/tx/" : "https://polygonscan.com/tx/";

  const rows = recentPasses
    .map((p) => {
      const statusCls =
        p.commissionStatus === "paid"
          ? "pill-safe"
          : p.commissionStatus === "eligible"
            ? "pill-info"
            : p.commissionStatus === "self_referral_blocked"
              ? "pill-danger"
              : "pill-warn";
      const payoutCell = p.payoutTxHash
        ? `<a href="${explorerBase}${encodeURIComponent(p.payoutTxHash)}" target="_blank" rel="noopener" class="mono" style="color:var(--cyan);text-decoration:underline;">${escapeHtml(p.payoutTxHash.slice(0, 10))}...&#8599;</a>`
        : `<span class="mono" style="color:var(--dim);">Pending sweep</span>`;
      return `<tr>
        <td class="mono" style="font-size:12px;">${new Date(p.createdAt).toLocaleDateString()}</td>
        <td class="mono">${escapeHtml(p.buyerMasked)}</td>
        <td class="mono" style="text-transform:uppercase;">${escapeHtml(p.tier)} (${escapeHtml(p.billingCycle)})</td>
        <td class="mono" style="text-transform:uppercase;">${escapeHtml(p.chain)}</td>
        <td class="mono">$${p.amountUsdc.toFixed(2)}</td>
        <td class="mono" style="color:var(--emerald);font-weight:700;">+$${p.partnerCommissionUsdc.toFixed(2)}</td>
        <td><span class="pill ${statusCls}">${escapeHtml(p.commissionStatus.toUpperCase())}</span></td>
        <td>${payoutCell}</td>
      </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Partner Dashboard: ${escapeHtml(partner.handle)} | NullClear Poly</title>
  <meta name="robots" content="noindex, follow" />
  <link rel="canonical" href="https://nullclear.com/partner/${escapeHtml(encodeURIComponent(partner.handle))}" />
  ${POLY_FONTS_HEAD}
  <style>
    ${POLY_SHELL_CSS}
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 20px; }
    @media (max-width: 860px) { .kpi-grid { grid-template-columns: 1fr 1fr; } }
  </style>
</head>
<body>
  ${renderPolyHeader("partners")}

  <main class="container" style="padding-top:34px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px;">
      <div>
        <div class="eyebrow">APPROVED PARTNER PORTAL &middot; ${(partner.revShareBps / 100).toFixed(0)}% LIFETIME USDC REV-SHARE</div>
        <h1 style="font-size:28px;font-weight:800;margin-top:4px;">${escapeHtml(partner.displayName)} <span class="mono" style="color:var(--muted);font-size:18px;">@${escapeHtml(partner.handle)}</span></h1>
        <div class="mono" style="font-size:12px;color:var(--dim);margin-top:4px;">
          Payout Wallet (${escapeHtml(partner.payoutChain.toUpperCase())} USDC): ${escapeHtml(partner.payoutWallet)}
        </div>
      </div>
      <span class="pill ${partner.approved ? "pill-safe" : "pill-danger"}">
        ${partner.approved ? "✓ WHITELISTED PARTNER" : "PENDING APPROVAL"}
      </span>
    </div>

    <div class="kpi-grid">
      <div class="card-muted">
        <div class="mono" style="font-size:11px;color:var(--dim);">ACTIVE ATTRIBUTED PASSES</div>
        <div class="mono" style="font-size:26px;font-weight:800;margin-top:4px;">${stats.activePasses} <span style="font-size:13px;color:var(--muted);">/ ${stats.totalAttributedPasses} total</span></div>
      </div>
      <div class="card-muted">
        <div class="mono" style="font-size:11px;color:var(--dim);">ACCRUED (7D HOLD)</div>
        <div class="mono" style="font-size:26px;font-weight:800;color:var(--amber);margin-top:4px;">$${stats.accruedPendingUsdc.toFixed(2)}</div>
      </div>
      <div class="card-muted" style="border-color:var(--cyan-border);">
        <div class="mono" style="font-size:11px;color:var(--dim);">ELIGIBLE FOR WEEKLY SWEEP</div>
        <div class="mono" style="font-size:26px;font-weight:800;color:var(--cyan);margin-top:4px;">$${stats.eligibleForSweepUsdc.toFixed(2)}</div>
        <div class="mono" style="font-size:11px;color:var(--muted);">Min payout: $${report.minPayoutUsdc} USDC</div>
      </div>
      <div class="card-muted" style="border-color:var(--emerald-border);">
        <div class="mono" style="font-size:11px;color:var(--dim);">TOTAL PAID ON-CHAIN</div>
        <div class="mono" style="font-size:26px;font-weight:800;color:var(--emerald);margin-top:4px;">$${stats.paidUsdc.toFixed(2)}</div>
      </div>
    </div>

    <!-- Partner Deep Links -->
    <div class="card" style="margin-top:20px;">
      <div class="eyebrow">FIRST-TOUCH ?ref= ATTRIBUTION LINKS</div>
      <h2 style="font-size:17px;font-weight:700;margin:4px 0 12px;">Your Tracked Partner URLs</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:12px;" class="mono">
        <div class="card-muted" style="word-break:break-all;"><span style="color:var(--dim);">Leaderboard:</span><br/><a href="${escapeHtml(links.leaderboard)}" style="color:var(--emerald);">${escapeHtml(links.leaderboard)}</a></div>
        <div class="card-muted" style="word-break:break-all;"><span style="color:var(--dim);">Pricing &amp; Passes:</span><br/><a href="${escapeHtml(links.pricing)}" style="color:var(--cyan);">${escapeHtml(links.pricing)}</a></div>
        <div class="card-muted" style="word-break:break-all;"><span style="color:var(--dim);">Guarded Terminal:</span><br/><a href="${escapeHtml(links.terminal)}" style="color:var(--text);">${escapeHtml(links.terminal)}</a></div>
        <div class="card-muted" style="word-break:break-all;"><span style="color:var(--dim);">Whale Audit Deep-Link Pattern:</span><br/><span style="color:var(--amber);">${escapeHtml(links.whaleTemplate)}</span></div>
      </div>
    </div>

    <!-- Attributed Pass Ledger -->
    <div class="card" style="margin-top:20px;">
      <div class="eyebrow">VERIFIABLE ATTRIBUTION LEDGER</div>
      <h2 style="font-size:17px;font-weight:700;margin:4px 0 12px;">Attributed USDC Passes &amp; Payouts</h2>
      <div class="table-wrap">
        <table class="poly-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Buyer</th>
              <th>Pass</th>
              <th>Chain</th>
              <th>Paid</th>
              <th>Your 50%</th>
              <th>Status</th>
              <th>Payout Tx</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="8" style="color:var(--muted);padding:20px;">No attributed passes yet. Share any tracked URL above to start earning 50% lifetime USDC rev-share.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  </main>

  ${renderPolyFooter()}
</body>
</html>`;
}
