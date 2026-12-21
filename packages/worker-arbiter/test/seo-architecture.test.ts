import { describe, it, expect } from "vitest";
import app from "../src/index.js";

const testEnv = {
  ENVIRONMENT: "development",
  ARBITER_PRIVATE_KEY:
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  LIVE_AUTOCOPY_ENABLED: "false"
};

function assertValidSeoHtml(html: string, expectedCanonical: string) {
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  expect(titleMatch).not.toBeNull();
  expect(titleMatch![1].length).toBeGreaterThan(10);
  expect(titleMatch![1].length).toBeLessThanOrEqual(65);
  expect(titleMatch![1]).not.toContain("—");

  const descMatch = html.match(/<meta name="description" content="([^"]+)"/i);
  expect(descMatch).not.toBeNull();
  expect(descMatch![1].length).toBeGreaterThan(40);
  expect(descMatch![1].length).toBeLessThanOrEqual(160);
  expect(descMatch![1]).not.toContain("—");

  expect(html).toContain(`<link rel="canonical" href="${expectedCanonical}" />`);
  const h1Matches = html.match(/<h1[\s>]/gi) || [];
  expect(h1Matches.length).toBe(1);

  expect(html).toContain('<nav class="page-jump-nav" aria-label="On this page"');
  expect(html).toContain('<script type="application/ld+json">');
  expect(html).not.toContain("AggregateRating");
}

describe("Forensic SEO & SERP Architecture Verification", () => {
  it("renders valid crawlable HTML, canonicals, jump-links, and JSON-LD across all nullclear.dev hubs", async () => {
    const devRoutes = [
      { path: "/", canonical: "https://nullclear.dev/" },
      { path: "/firewall", canonical: "https://nullclear.dev/firewall" },
      { path: "/x402", canonical: "https://nullclear.dev/x402" },
      { path: "/buy-pass", canonical: "https://nullclear.dev/buy-pass" },
      { path: "/history", canonical: "https://nullclear.dev/history" },
      { path: "/leaderboard", canonical: "https://nullclear.dev/leaderboard" }
    ];

    for (const r of devRoutes) {
      const res = await app.fetch(new Request(`https://nullclear.dev${r.path}`), testEnv);
      expect(res.status).toBe(200);
      const html = await res.text();
      assertValidSeoHtml(html, r.canonical);
      expect(html).not.toContain('<meta name="robots" content="noindex');
    }

    // Check Organization sameAs on /
    const homeHtml = await (await app.fetch(new Request("https://nullclear.dev/"), testEnv)).text();
    expect(homeHtml).toContain("https://github.com/Nullclear-Protocol/nullclear");
    expect(homeHtml).toContain("FAQPage");

    // Check /buy-pass?tier=pro gets clean canonical + noindex, follow
    const passVariantHtml = await (
      await app.fetch(new Request("https://nullclear.dev/buy-pass?tier=pro"), testEnv)
    ).text();
    expect(passVariantHtml).toContain('<link rel="canonical" href="https://nullclear.dev/buy-pass" />');
    expect(passVariantHtml).toContain('<meta name="robots" content="noindex, follow" />');
  });

  it("renders valid crawlable HTML, canonicals, jump-links, and JSON-LD across all nullclear.com hubs", async () => {
    const comRoutes = [
      { path: "/", canonical: "https://nullclear.com/" },
      { path: "/calculator", canonical: "https://nullclear.com/calculator" },
      { path: "/leaderboard", canonical: "https://nullclear.com/leaderboard" },
      { path: "/live", canonical: "https://nullclear.com/live" },
      { path: "/terminal", canonical: "https://nullclear.com/terminal" },
      { path: "/pricing", canonical: "https://nullclear.com/pricing" },
      { path: "/partners", canonical: "https://nullclear.com/partners" },
      { path: "/about", canonical: "https://nullclear.com/about" },
      { path: "/safepay", canonical: "https://nullclear.com/safepay" },
      { path: "/for/freelancers", canonical: "https://nullclear.com/for/freelancers" },
      { path: "/for/data-brokers", canonical: "https://nullclear.com/for/data-brokers" },
      { path: "/for/ai-bounties", canonical: "https://nullclear.com/for/ai-bounties" },
      { path: "/for/otc-digital", canonical: "https://nullclear.com/for/otc-digital" }
    ];

    for (const r of comRoutes) {
      const res = await app.fetch(new Request(`https://nullclear.com${r.path}`), testEnv);
      expect(res.status).toBe(200);
      const html = await res.text();
      assertValidSeoHtml(html, r.canonical);
      expect(html).not.toContain('<meta name="robots" content="noindex');
    }

    // Filter / referral / utm query variants must canonicalize cleanly & emit noindex, follow
    const filterHtml = await (
      await app.fetch(new Request("https://nullclear.com/leaderboard?category=geopolitics"), testEnv)
    ).text();
    expect(filterHtml).toContain('<link rel="canonical" href="https://nullclear.com/leaderboard" />');
    expect(filterHtml).toContain('<meta name="robots" content="noindex, follow" />');

    const utmHtml = await (
      await app.fetch(new Request("https://nullclear.com/for/freelancers?utm_term=USDC+Escrow"), testEnv)
    ).text();
    expect(utmHtml).toContain('<link rel="canonical" href="https://nullclear.com/for/freelancers" />');
    expect(utmHtml).toContain('<meta name="robots" content="noindex, follow" />');

    // Ephemeral deal rooms must be noindex, nofollow
    const dealHtml = await (
      await app.fetch(new Request("https://nullclear.com/deal/demo-ai-audit-101"), testEnv)
    ).text();
    expect(dealHtml).toContain('<meta name="robots" content="noindex, nofollow" />');
  });

  it("enforces apex 301 redirects, trailing-slash normalization, clean sitemaps, robots.txt, and /llms.txt", async () => {
    const wwwDev = await app.fetch(new Request("https://www.nullclear.dev/firewall"), testEnv);
    expect(wwwDev.status).toBe(301);
    expect(wwwDev.headers.get("Location")).toBe("https://nullclear.dev/firewall");

    const wwwCom = await app.fetch(new Request("https://www.nullclear.com/calculator"), testEnv);
    expect(wwwCom.status).toBe(301);
    expect(wwwCom.headers.get("Location")).toBe("https://nullclear.com/calculator");

    const slashRes = await app.fetch(new Request("https://nullclear.dev/firewall/"), testEnv);
    expect(slashRes.status).toBe(301);
    expect(slashRes.headers.get("Location")).toBe("https://nullclear.dev/firewall");

    const featuresRes = await app.fetch(new Request("https://nullclear.dev/features"), testEnv);
    expect(featuresRes.status).toBe(301);
    expect(featuresRes.headers.get("Location")).toBe("/firewall#features");

    // nullclear.dev/sitemap.xml must ONLY contain nullclear.dev canonical URLs
    const devSitemap = await (await app.fetch(new Request("https://nullclear.dev/sitemap.xml"), testEnv)).text();
    expect(devSitemap).toContain("https://nullclear.dev/firewall");
    expect(devSitemap).toContain("https://nullclear.dev/buy-pass");
    expect(devSitemap).not.toContain("https://nullclear.com/");
    expect(devSitemap).not.toContain("openapi.json");

    // nullclear.com/sitemap.xml must include /about and all SafePay verticals, and exclude /deal/
    const comSitemap = await (await app.fetch(new Request("https://nullclear.com/sitemap.xml"), testEnv)).text();
    expect(comSitemap).toContain("https://nullclear.com/about");
    expect(comSitemap).toContain("https://nullclear.com/for/ai-bounties");
    expect(comSitemap).not.toContain("/deal/");

    const devRobots = await (await app.fetch(new Request("https://nullclear.dev/robots.txt"), testEnv)).text();
    expect(devRobots).toContain("Disallow: /v1/");
    expect(devRobots).toContain("Sitemap: https://nullclear.dev/sitemap.xml");

    const comRobots = await (await app.fetch(new Request("https://nullclear.com/robots.txt"), testEnv)).text();
    expect(comRobots).toContain("Disallow: /deal/");
    expect(comRobots).toContain("Sitemap: https://nullclear.com/sitemap.xml");

    const llms = await (await app.fetch(new Request("https://nullclear.dev/llms.txt"), testEnv)).text();
    expect(llms).toContain("## Canonical Web Hubs & Pricing Summary");
    expect(llms).toContain("https://nullclear.com/safepay");
  });

  it("sets HSTS on HTTPS responses (including 402 challenges) and emits valid Dataset license and creator schema", async () => {
    const https402 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/buy-pass"),
      testEnv
    );
    expect(https402.status).toBe(402);
    expect(https402.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains"
    );

    const httpResp = await app.fetch(
      new Request("http://api.nullclear.dev/v1/bazaar/buy-pass"),
      testEnv
    );
    expect(httpResp.headers.get("Strict-Transport-Security")).toBeNull();

    for (const url of [
      "https://nullclear.com/leaderboard",
      "https://nullclear.dev/leaderboard"
    ]) {
      const res = await app.fetch(new Request(url), testEnv);
      expect(res.status).toBe(200);
      expect(res.headers.get("Strict-Transport-Security")).toBe(
        "max-age=31536000; includeSubDomains"
      );
      const html = await res.text();
      const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      expect(match).not.toBeNull();
      const schema = JSON.parse(match![1]);
      const dataset = schema["@graph"].find((n: any) => n["@type"] === "Dataset");
      expect(dataset).toBeDefined();
      expect(dataset.license).toBe("https://opensource.org/licenses/MIT");
      expect(dataset.creator["@type"]).toBe("Organization");
      expect(dataset.creator.name).toBe("NullClear");
    }
  });
});
