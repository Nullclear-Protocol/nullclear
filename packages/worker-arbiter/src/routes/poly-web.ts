import { Hono } from "hono";
import type { Env } from "../env.js";
import { getTrendingScans } from "../services/forensics-engine.js";
import { auditPolymarketWhale } from "../services/poly-api.js";
import {
  getPartnerDashboardReport,
  normalizePartnerHandle
} from "../services/poly-partners.js";
import { getPolyStore } from "../services/poly-store.js";
import { renderPolyAboutHtml } from "../ui/poly-about.js";
import { renderPolyCalculatorHtml } from "../ui/poly-calculator.js";
import { renderPolyHomeHtml } from "../ui/poly-home.js";
import { renderPolyLeaderboardHtml } from "../ui/poly-leaderboard.js";
import { renderPolyLiveHtml } from "../ui/poly-live.js";
import {
  renderPolyPartnerDashboardHtml,
  renderPolyPartnersHtml
} from "../ui/poly-partners.js";
import { renderPolyPricingHtml } from "../ui/poly-pricing.js";
import { renderPolyTerminalHtml } from "../ui/poly-terminal.js";
import { renderPolyWhaleHtml } from "../ui/poly-whale.js";
import { buildRobotsTxt, LLMS_CACHE_CONTROL } from "../services/llms-robots.js";

export const polyWebRouter = new Hono<Env>();

// First-touch ?ref=<partner_handle> attribution cookie middleware (90-day attribution window)
polyWebRouter.use("*", async (c, next) => {
  await next();
  const ref = normalizePartnerHandle(c.req.query("ref"));
  const existingCookie = c.req.header("cookie") || "";
  if (ref && !/(?:^|;\s*)nc_ref=/i.test(existingCookie)) {
    c.header(
      "Set-Cookie",
      `nc_ref=${encodeURIComponent(ref)}; Path=/; Max-Age=${86400 * 90}; SameSite=Lax; Secure`
    );
  }
});

// GET / — Refreshed Polymarket Policy-Guarded Execution & Whale Auditor Landing Page
polyWebRouter.get("/", async (c) => {
  const store = getPolyStore(c.env);
  const whales = await store.listAuditedWhales({ limit: 5 });
  return c.html(renderPolyHomeHtml(whales));
});

// GET /calculator — Free Tool 1: 2026 Real Fee & Copy-Tax Calculator
polyWebRouter.get("/calculator", (c) => {
  return c.html(renderPolyCalculatorHtml());
});

// GET /whale/:address — Free Tool 2: Indexable Whale Reality & Copyability Auditor
polyWebRouter.get("/whale/:address", async (c) => {
  const address = (c.req.param("address") || "").trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return c.html(
      `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>Invalid Wallet — NullClear</title></head><body style="background:#07090D;color:#F8FAFC;font-family:sans-serif;padding:48px;text-align:center;"><h1>Invalid Polymarket Address</h1><p style="color:#94A3B8;margin:12px 0;">Expected a 42-character Polygon 0x address.</p><a href="/" style="color:#10B981;">&larr; Back to NullClear</a></body></html>`,
      400
    );
  }
  const forceRefresh = c.req.query("refresh") === "true";
  const audited = await auditPolymarketWhale(address, c.env, { forceRefresh });
  c.header("Cache-Control", "public, max-age=180");
  return c.html(renderPolyWhaleHtml(audited));
});

// GET /leaderboard — Free Tool 3: Copyable Whale Leaderboard (sorted by Net Copier PnL)
polyWebRouter.get("/leaderboard", async (c) => {
  const rawCategory = (c.req.query("category") || "").trim().toLowerCase();
  const category = rawCategory || "all";
  const store = getPolyStore(c.env);
  const whales = await store.listAuditedWhales({ category, limit: 100 });
  return c.html(renderPolyLeaderboardHtml(whales, category, Boolean(rawCategory && rawCategory !== "all")));
});

// GET /live — Live Whale Feed populated by Cloudflare Worker cron + D1 Copy-Tax verdicts
polyWebRouter.get("/live", async (c) => {
  const rawCategory = (c.req.query("category") || "").trim().toLowerCase();
  const rawVerdict = (c.req.query("verdict") || "").trim().toUpperCase();
  const category = rawCategory || "all";
  const verdict = rawVerdict || "ALL";
  const store = getPolyStore(c.env);
  const alerts = await store.listLiveWhaleAlerts({ category, verdict, limit: 40 });
  c.header("Cache-Control", "public, max-age=30");
  const isFiltered =
    Boolean(rawCategory && rawCategory !== "all") ||
    Boolean(rawVerdict && rawVerdict !== "ALL");
  return c.html(renderPolyLiveHtml(alerts, category, verdict, isFiltered));
});

// GET /terminal — Phase 2 Non-Custodial Guarded Execution Terminal & Paper Mode
polyWebRouter.get("/terminal", (c) => {
  const liveAutocopyEnabled =
    String(c.env?.LIVE_AUTOCOPY_ENABLED || "false").toLowerCase() === "true";
  const hasQueryOverrides = Boolean(
    c.req.query("copy") ||
      c.req.query("asset") ||
      c.req.query("title") ||
      c.req.query("category") ||
      c.req.query("price") ||
      c.req.query("size") ||
      c.req.query("maker") ||
      c.req.query("mode")
  );
  return c.html(
    renderPolyTerminalHtml({
      copyWhale: c.req.query("copy") || undefined,
      assetId: c.req.query("asset") || undefined,
      marketTitle: c.req.query("title") || undefined,
      category: c.req.query("category") || undefined,
      price: c.req.query("price") || undefined,
      size: c.req.query("size") || undefined,
      makerOnly: c.req.query("maker") === "1",
      mode: c.req.query("mode") === "live" ? "live" : "paper",
      liveAutocopyEnabled,
      noindex: hasQueryOverrides
    })
  );
});

// GET /pricing — Non-Custodial Polygon & Base USDC 30d/90d Pass Checkout
polyWebRouter.get("/pricing", (c) => {
  const cookie = c.req.header("cookie") || "";
  const cookieMatch = cookie.match(/(?:^|;\s*)nc_ref=([^;]+)/i);
  const refParam = c.req.query("ref");
  const referredBy =
    normalizePartnerHandle(refParam) ||
    (cookieMatch?.[1] ? normalizePartnerHandle(decodeURIComponent(cookieMatch[1])) : null);
  return c.html(
    renderPolyPricingHtml({
      treasuryWallet: c.env?.TREASURY_WALLET_ADDRESS,
      referredBy,
      noindex: Boolean(refParam)
    })
  );
});

// GET /partners — Zero-Conflict 50% Lifetime USDC Partner Program & Rev-Share Calculator
polyWebRouter.get("/partners", (c) => {
  return c.html(renderPolyPartnersHtml());
});

// GET /about — Operator, Custody & Security Disclosure
polyWebRouter.get("/about", (c) => {
  return c.html(renderPolyAboutHtml());
});

// GET /partner/:handle — Public Read-Only Approved Partner Attribution & Payout Dashboard
polyWebRouter.get("/partner/:handle", async (c) => {
  const handle = (c.req.param("handle") || "").trim();
  const report = await getPartnerDashboardReport(handle, c.env);
  if (!report) {
    return c.html(
      `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>Partner Not Found — NullClear Poly</title></head><body style="background:#07090D;color:#F8FAFC;font-family:sans-serif;padding:48px;text-align:center;"><h1>Approved Partner Handle Not Found</h1><p style="color:#94A3B8;margin:12px 0;">NullClear Poly whitelists partner handles to prevent self-referral abuse. Email <a href="mailto:ops@nullclear.dev" style="color:#10B981;">ops@nullclear.dev</a> to activate yours.</p><a href="/partners" style="color:#38BDF8;">&larr; View Partner Program</a></body></html>`,
      404
    );
  }
  return c.html(renderPolyPartnerDashboardHtml(report));
});

// GET /sitemap.xml — Dynamic SEO Sitemap including /, /calculator, /leaderboard, /terminal, /pricing, /partners, all cached D1 /whale/:address pages, plus SafePay & scan pages
polyWebRouter.get("/sitemap.xml", async (c) => {
  const [whales, trending] = await Promise.all([
    getPolyStore(c.env).listAuditedWhales({ limit: 250 }),
    getTrendingScans(c.env, undefined, 25)
  ]);

  const urls = [
    "https://nullclear.com/",
    "https://nullclear.com/live",
    "https://nullclear.com/calculator",
    "https://nullclear.com/leaderboard",
    "https://nullclear.com/terminal",
    "https://nullclear.com/pricing",
    "https://nullclear.com/partners",
    "https://nullclear.com/about",
    ...whales.map((w) => `https://nullclear.com/whale/${w.address}`),
    "https://nullclear.com/safepay",
    "https://nullclear.com/for/freelancers",
    "https://nullclear.com/for/data-brokers",
    "https://nullclear.com/for/ai-bounties",
    "https://nullclear.com/for/otc-digital",
    ...trending.map((t) => `https://nullclear.com/scan/${t.chain}/${t.address}`)
  ];

  const uniqueUrls = Array.from(new Set(urls));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${uniqueUrls
  .map(
    (u) => `  <url>
    <loc>${u}</loc>
    <changefreq>daily</changefreq>
    <priority>${u === "https://nullclear.com/" ? "1.0" : u.includes("/whale/") ? "0.95" : "0.9"}</priority>
  </url>`
  )
  .join("\n")}
</urlset>`;
  c.header("Content-Type", "application/xml; charset=utf-8");
  return c.body(xml);
});

// GET /robots.txt
polyWebRouter.get("/robots.txt", (c) => {
  return c.body(buildRobotsTxt("nullclear.com"), 200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": LLMS_CACHE_CONTROL
  });
});
