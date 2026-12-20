import {
  NULLCLEAR_TREASURY_ADDRESS,
  POLYMARKET_USDC_CONTRACTS,
  POLY_PASS_PLANS
} from "@nullclear/shared";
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

const POLY_PRICING_FAQS: FaqItem[] = [
  {
    question: "Which chains and USDC tokens are accepted for Poly Passes?",
    answer:
      "Polygon USDC / USDC.e (default) and Base Mainnet USDC are accepted directly on-chain with zero Stripe, zero KYC, and zero custodial wallets."
  },
  {
    question: "How is my pass activated after sending USDC?",
    answer:
      "Paste your sending wallet address and the ERC-20 transfer transaction hash into Step 2. NullClear verifies the on-chain Transfer receipt and activates your 30-day or 90-day pass immediately."
  },
  {
    question: "What does the 7-Day Verification Guarantee cover?",
    answer:
      "If any policy check or telemetry audit fails verification within 7 days of activation, contact ops@nullclear.dev with your tx hash and pass ID for resolution."
  }
];

export function renderPolyPricingHtml(params?: {
  treasuryWallet?: string;
  referredBy?: string | null;
  noindex?: boolean;
}): string {
  const treasury = params?.treasuryWallet || NULLCLEAR_TREASURY_ADDRESS;
  const referredBy = params?.referredBy || "";
  const plansJson = JSON.stringify(POLY_PASS_PLANS);
  const contractsJson = JSON.stringify(POLYMARKET_USDC_CONTRACTS);
  const title = "NullClear Poly USDC Passes (Polygon & Base) | NullClear";
  const description =
    "30-day ($39/$99) and 90-day ($99/$249) non-custodial Polygon and Base USDC passes. Zero KYC, zero private keys, 7-day verification guarantee.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: "NullClear Poly Guarded Execution Pass",
        description,
        url: `${CANONICAL_COM_ORIGIN}/pricing`,
        brand: { "@id": `${CANONICAL_COM_ORIGIN}/#organization` },
        offers: [
          { "@type": "Offer", name: "Starter 30-Day Pass", price: "39.00", priceCurrency: "USD" },
          { "@type": "Offer", name: "Starter 90-Day Pass", price: "99.00", priceCurrency: "USD" },
          { "@type": "Offer", name: "Pro 30-Day Pass", price: "99.00", priceCurrency: "USD" },
          { "@type": "Offer", name: "Pro 90-Day Pass", price: "249.00", priceCurrency: "USD" }
        ]
      },
      buildBreadcrumbSchema([
        { name: "NullClear Poly", url: `${CANONICAL_COM_ORIGIN}/` },
        { name: "USDC Passes", url: `${CANONICAL_COM_ORIGIN}/pricing` }
      ]),
      buildFaqSchema(POLY_PRICING_FAQS)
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
    canonicalUrl: `${CANONICAL_COM_ORIGIN}/pricing`,
    robots: params?.noindex ? "noindex, follow" : undefined,
    jsonLd
  })}
  ${POLY_FONTS_HEAD}
  <style>
    ${POLY_SHELL_CSS}
    .billing-toggle { display: inline-flex; background: var(--surface); border: 1px solid var(--border-strong); border-radius: 10px; padding: 4px; gap: 4px; margin-top: 18px; }
    .bt-btn { padding: 8px 16px; border-radius: 7px; border: none; background: transparent; color: var(--muted); font-size: 13px; font-weight: 700; cursor: pointer; }
    .bt-btn.active { background: var(--emerald); color: #03150F; }
    .tier-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 24px; }
    .feat-list { list-style: none; display: flex; flex-direction: column; gap: 9px; margin: 16px 0 22px; font-size: 13.5px; color: var(--muted); }
    .feat-list li strong { color: var(--text); }
    .activate-grid { display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 20px; margin-top: 24px; }
    @media (max-width: 860px) {
      .tier-grid, .activate-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  ${renderPolyHeader("pricing")}

  <main class="container" style="padding-top:38px;">
    <div style="text-align:center;max-width:760px;margin:0 auto;">
      <div class="eyebrow">NON-CUSTODIAL USDC PASSES &middot; POLYGON (DEFAULT) &amp; BASE &middot; ZERO KYC</div>
      <h1 style="font-size:clamp(28px,4vw,42px);font-weight:800;letter-spacing:-0.03em;margin-top:8px;">
        Stop Paying Invisible Copy-Tax on Polymarket.
      </h1>
      <p style="color:var(--muted);font-size:15px;margin-top:10px;">
        Flat 30-day or 90-day USDC passes with zero card processors and zero private-key custody. Built strictly as an execution &amp; risk-guardrail layer that complements your favorite whale-alert feeds.
      </p>

      <div class="billing-toggle" role="tablist">
        <button type="button" id="btnCycle30" class="bt-btn" onclick="setCycle('30d')">30-Day Pass</button>
        <button type="button" id="btnCycle90" class="bt-btn active" onclick="setCycle('90d')">90-Day Pass (Save ~16% &middot; Zero Monthly Friction)</button>
      </div>
    </div>

    ${referredBy ? `
    <div class="card-muted" style="margin-top:18px;border-color:var(--emerald-border);text-align:center;font-size:13px;">
      <span class="pill pill-safe">PARTNER ATTRIBUTION ACTIVE</span>
      <span style="margin-left:8px;">Referred by <strong class="mono">${escapeHtml(referredBy)}</strong> - 50% of your pass supports this approved partner on-chain.</span>
    </div>` : ""}

    ${renderPageJumpNav(
      [
        { id: "plans", label: "USDC Pass Plans" },
        { id: "activate-box", label: "On-Chain Activation" },
        { id: "partners", label: "Partner Rev-Share" },
        { id: "faq", label: "FAQ" }
      ],
      "poly"
    )}

    <div id="plans" class="tier-grid scroll-mt-24">
      <!-- Starter Tier -->
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="pill pill-info">STARTER &middot; POLICY GUARD &amp; FORENSICS</span>
          <span id="starterSavePill" class="pill pill-safe">Save 15%</span>
        </div>
        <div style="margin-top:14px;display:flex;align-items:baseline;gap:8px;">
          <span id="starterPrice" class="mono" style="font-size:38px;font-weight:800;">$99</span>
          <span id="starterPeriod" class="mono" style="color:var(--muted);font-size:14px;">USDC / 90 days</span>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-top:6px;">
          For traders and developers who already use whale alerts or track wallets manually and want forensic C-Score filtering + hard risk guardrails.
        </p>
        <ul class="feat-list">
          <li>✓ <strong>Unlimited Live Whale C-Score Audits</strong> (Nov 20, 2026 fee schedule)</li>
          <li>✓ <strong>3-Mode EIP-712 Policy Guardrails</strong> (Strict / Balanced / Degen)</li>
          <li>✓ <strong>Dodged Bullets Counterfactual Ledger</strong> (tracks blocked fees &amp; slippage)</li>
          <li>✓ <strong>Paper Copy Terminal</strong> + Verifiable Public Policy Receipts</li>
          <li>✓ <strong>BYO Discord &amp; JSON Webhook Bridge</strong> for your own bots</li>
        </ul>
        <button type="button" class="btn btn-secondary" style="width:100%;" onclick="selectPlan('starter')">
          Select Starter Pass &rarr;
        </button>
      </div>

      <!-- Pro Tier -->
      <div class="card" style="border-color:var(--emerald-border);">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="pill pill-safe">PRO &middot; GUARDED EXECUTION &amp; AUTO-COPY BETA</span>
          <span id="proSavePill" class="pill pill-safe">Save 16%</span>
        </div>
        <div style="margin-top:14px;display:flex;align-items:baseline;gap:8px;">
          <span id="proPrice" class="mono" style="font-size:38px;font-weight:800;color:var(--emerald);">$249</span>
          <span id="proPeriod" class="mono" style="color:var(--muted);font-size:14px;">USDC / 90 days</span>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-top:6px;">
          For active international bankrolls ($10K+) running non-custodial CLOB V2 guarded execution and onboarding into our guarded auto-copy beta.
        </p>
        <ul class="feat-list">
          <li>✓ <strong>Everything in Starter</strong> (unlimited audits, ledger &amp; webhooks)</li>
          <li>✓ <strong>Non-Custodial Live CLOB V2 Execution</strong> (zero private-key custody)</li>
          <li>✓ <strong>User-Approved Multi-Wallet Risk Profiles</strong> (no arbitrary slot caps)</li>
          <li>✓ <strong>Priority Guarded Auto-Copy Beta Access</strong> (rolling out to Pro holders first)</li>
          <li>✓ <strong>7-Day Verification Guarantee</strong> &middot; Direct Polygon or Base USDC settlement</li>
        </ul>
        <button type="button" class="btn btn-primary" style="width:100%;" onclick="selectPlan('pro')">
          Select Pro Pass &rarr;
        </button>
      </div>
    </div>

    <!-- On-Chain Activation Box -->
    <section id="activate-box" class="card scroll-mt-24" style="margin-top:24px;border-color:var(--cyan-border);">
      <div class="eyebrow">INSTANT ON-CHAIN ACTIVATION (POLYGON USDC DEFAULT OR BASE USDC)</div>
      <h2 style="font-size:20px;font-weight:800;margin-top:4px;">Activate Your Non-Custodial Pass</h2>

      <div class="activate-grid">
        <div class="card-muted">
          <div class="mono" style="font-size:11px;color:var(--cyan);font-weight:700;">STEP 1 &middot; SEND EXACT USDC TO NULLCLEAR TREASURY</div>
          <div style="margin-top:12px;font-size:13px;">
            <div style="color:var(--muted);margin-bottom:4px;">Treasury Wallet (Polygon &amp; Base):</div>
            <div class="mono" style="background:#05070B;padding:10px;border-radius:7px;border:1px solid var(--border);word-break:break-all;font-size:12px;color:var(--emerald);">${escapeHtml(treasury)}</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">
            <div>
              <div style="font-size:11.5px;color:var(--muted);margin-bottom:4px;">Selected Plan</div>
              <select id="actPlanId" class="select" onchange="updateActSummary()">
                <option value="starter_30d">Starter — 30d ($39 USDC)</option>
                <option value="starter_90d">Starter — 90d ($99 USDC)</option>
                <option value="pro_30d">Pro — 30d ($99 USDC)</option>
                <option value="pro_90d" selected>Pro — 90d ($249 USDC)</option>
              </select>
            </div>
            <div>
              <div style="font-size:11.5px;color:var(--muted);margin-bottom:4px;">Payment Chain</div>
              <select id="actChain" class="select" onchange="updateActSummary()">
                <option value="polygon" selected>Polygon (Default &middot; USDC / USDC.e)</option>
                <option value="base">Base Mainnet (USDC)</option>
              </select>
            </div>
          </div>
          <div id="actContractInfo" class="mono" style="font-size:11px;color:var(--dim);margin-top:10px;word-break:break-all;"></div>
          <div style="font-size:12px;color:var(--muted);margin-top:12px;line-height:1.5;">
            <strong>Compliance Notice:</strong> Read-only analytics, C-Score audits, and Paper Mode are accessible worldwide. Live Polymarket International execution enforces edge geoblocking across restricted jurisdictions (including US, UK, FR, DE, AU, ON/QC/BC/AB).
          </div>
        </div>

        <div class="card-muted">
          <div class="mono" style="font-size:11px;color:var(--emerald);font-weight:700;">STEP 2 &middot; VERIFY TX HASH ON-CHAIN</div>
          <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px;">
            <div>
              <label style="font-size:12px;color:var(--muted);display:block;margin-bottom:4px;">Your Wallet Address (Polygon / Base 0x...)</label>
              <input id="actWallet" class="input" placeholder="0x..." />
            </div>
            <div>
              <label style="font-size:12px;color:var(--muted);display:block;margin-bottom:4px;">USDC Transfer Tx Hash (0x...)</label>
              <input id="actTxHash" class="input" placeholder="0x..." />
            </div>
            <div>
              <label style="font-size:12px;color:var(--muted);display:block;margin-bottom:4px;">Approved Partner Handle (Optional)</label>
              <input id="actRef" class="input" value="${escapeHtml(referredBy)}" placeholder="e.g. polyalerthub" />
            </div>
            <button type="button" class="btn btn-primary" onclick="activatePass()">
              Verify On-Chain &amp; Activate Pass
            </button>
            <div id="actMsg" class="mono" style="font-size:12px;color:var(--muted);white-space:pre-wrap;"></div>
          </div>
        </div>
      </div>
    </section>

    <div id="partners" class="card scroll-mt-24" style="margin-top:20px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
      <div>
        <div class="eyebrow">WHALE TRACKER, DISCORD BOT, OR X CALLER?</div>
        <h2 style="font-size:18px;font-weight:800;margin-top:4px;">Earn 50% Lifetime USDC Rev-Share ($19.50-$124.50 per pass)</h2>
        <p style="font-size:13.5px;color:var(--muted);margin-top:4px;">
          Zero conflict with your alert product. Link your users to NullClear's auditor &amp; execution guardrails and receive weekly Polygon/Base USDC payouts.
        </p>
      </div>
      <a href="/partners" class="btn btn-secondary">View Partner Program &rarr;</a>
    </div>

    ${renderFaqSection(POLY_PRICING_FAQS, { eyebrow: "PRICING FAQ", heading: "Frequently Asked Questions", variant: "poly" })}
  </main>

  ${renderPolyFooter()}

  <script>
    const PLANS = ${plansJson};
    const CONTRACTS = ${contractsJson};
    let activeCycle = '90d';

    function initRef() {
      const refInput = document.getElementById('actRef');
      if (!refInput.value) {
        const stored = localStorage.getItem('nc_poly_ref');
        if (stored) refInput.value = stored;
      }
    }

    function setCycle(cycle) {
      activeCycle = cycle === '30d' ? '30d' : '90d';
      document.getElementById('btnCycle30').className = 'bt-btn' + (activeCycle === '30d' ? ' active' : '');
      document.getElementById('btnCycle90').className = 'bt-btn' + (activeCycle === '90d' ? ' active' : '');
      const st = PLANS['starter_' + activeCycle];
      const pr = PLANS['pro_' + activeCycle];
      document.getElementById('starterPrice').textContent = '$' + st.priceUsdc;
      document.getElementById('starterPeriod').textContent = 'USDC / ' + st.durationDays + ' days';
      document.getElementById('starterSavePill').style.display = st.savingsNote ? 'inline-flex' : 'none';
      document.getElementById('proPrice').textContent = '$' + pr.priceUsdc;
      document.getElementById('proPeriod').textContent = 'USDC / ' + pr.durationDays + ' days';
      document.getElementById('proSavePill').style.display = pr.savingsNote ? 'inline-flex' : 'none';
      document.getElementById('actPlanId').value = 'pro_' + activeCycle;
      updateActSummary();
    }

    function selectPlan(tier) {
      document.getElementById('actPlanId').value = tier + '_' + activeCycle;
      updateActSummary();
      document.getElementById('activate-box').scrollIntoView({ behavior: 'smooth' });
    }

    function updateActSummary() {
      const chain = document.getElementById('actChain').value;
      const plan = PLANS[document.getElementById('actPlanId').value];
      const list = CONTRACTS[chain] || [];
      document.getElementById('actContractInfo').textContent =
        'Exact Amount: $' + plan.priceUsdc + ' USDC on ' + chain.toUpperCase() + ' | Accepted USDC contract(s): ' + list.join(', ');
    }

    async function activatePass() {
      const msg = document.getElementById('actMsg');
      msg.style.color = 'var(--cyan)';
      msg.textContent = 'Verifying ERC-20 USDC Transfer receipt on-chain...';
      try {
        const res = await fetch('/api/poly/pass/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId: document.getElementById('actPlanId').value,
            chain: document.getElementById('actChain').value,
            walletAddress: document.getElementById('actWallet').value.trim(),
            txHash: document.getElementById('actTxHash').value.trim(),
            partnerHandle: document.getElementById('actRef').value.trim() || null
          })
        });
        const data = await res.json();
        if (!data.success) {
          msg.style.color = 'var(--rose)';
          msg.textContent = '✕ ' + (data.error || 'Verification failed');
          return;
        }
        msg.style.color = 'var(--emerald)';
        msg.textContent =
          '✓ Pass Activated: ' + data.pass.id + ' (' + data.pass.tier.toUpperCase() + ' / ' + data.pass.billingCycle + ')\\n' +
          'Expires: ' + new Date(data.pass.expiresAt).toLocaleDateString() + '\\n' +
          (data.attributionNote || '');
      } catch (e) {
        msg.style.color = 'var(--rose)';
        msg.textContent = '✕ Network error: ' + e.message;
      }
    }

    initRef();
    updateActSummary();
  </script>
</body>
</html>`;
}
