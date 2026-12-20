import { escapeHtml } from "./dev-shell.js";

export const CANONICAL_DEV_ORIGIN = "https://nullclear.dev";
export const CANONICAL_COM_ORIGIN = "https://nullclear.com";
export const DEFAULT_OG_IMAGE_DEV = "https://nullclear.dev/opengraph-image.png";
export const DEFAULT_OG_IMAGE_COM = "https://nullclear.com/opengraph-image.png";

/**
 * Centralized external authority profiles for Organization sameAs JSON-LD.
 * Add verified LinkedIn, Crunchbase, Product Hunt, or directory URLs here;
 * empty entries are filtered out automatically before emitting schema.
 */
export const ENTITY_SAME_AS_URLS: string[] = [
  "https://github.com/Nullclear-Protocol/nullclear",
  "https://github.com/mithgalalfayez",
  "https://x.com/MithgalF",
  "https://www.npmjs.com/package/@nullclear/mcp",
  "https://www.npmjs.com/package/@nullclear/agentkit",
  "https://www.npmjs.com/package/@nullclear/plugin-eliza",
  "" // Placeholder for LinkedIn / Crunchbase / Product Hunt directory URL
];

export function getEntitySameAsUrls(extraUrls: string[] = []): string[] {
  return Array.from(
    new Set(
      [...ENTITY_SAME_AS_URLS, ...extraUrls]
        .map((u) => u.trim())
        .filter((u) => u.length > 0)
    )
  );
}

export interface JumpNavItem {
  id: string;
  label: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface BreadcrumbItem {
  name: string;
  url: string;
}

export function renderJsonLdScript(schema: unknown): string {
  const raw = JSON.stringify(schema).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${raw}</script>`;
}

export function buildOrganizationEntity(origin: typeof CANONICAL_DEV_ORIGIN | typeof CANONICAL_COM_ORIGIN) {
  const peerOrigin = origin === CANONICAL_DEV_ORIGIN ? CANONICAL_COM_ORIGIN : CANONICAL_DEV_ORIGIN;
  return {
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: "NullClear",
    legalName: "NullClear Organization",
    url: origin,
    logo: `${origin}/favicon.svg`,
    email: "ops@nullclear.dev",
    sameAs: getEntitySameAsUrls([peerOrigin]),
    contactPoint: {
      "@type": "ContactPoint",
      email: "ops@nullclear.dev",
      contactType: "technical and operations support"
    }
  };
}

export function buildWebSiteEntity(
  origin: typeof CANONICAL_DEV_ORIGIN | typeof CANONICAL_COM_ORIGIN,
  name: string,
  description: string
) {
  return {
    "@type": "WebSite",
    "@id": `${origin}/#website`,
    name,
    url: origin,
    description,
    publisher: { "@id": `${origin}/#organization` }
  };
}

export function buildBreadcrumbSchema(items: BreadcrumbItem[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url
    }))
  };
}

export function buildFaqSchema(faqs: FaqItem[]) {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer
      }
    }))
  };
}

export function renderSeoHeadTags(opts: {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType?: "website" | "article";
  ogImage?: string;
  robots?: string;
  markdownAlternate?: string;
  jsonLd?: unknown;
}): string {
  const ogType = opts.ogType || "website";
  const ogImage =
    opts.ogImage ||
    (opts.canonicalUrl.startsWith(CANONICAL_COM_ORIGIN)
      ? DEFAULT_OG_IMAGE_COM
      : DEFAULT_OG_IMAGE_DEV);

  const robotsMeta = opts.robots
    ? `\n  <meta name="robots" content="${escapeHtml(opts.robots)}" />`
    : "";
  const mdLink = opts.markdownAlternate
    ? `\n  <link rel="alternate" type="text/markdown" href="${escapeHtml(opts.markdownAlternate)}" title="Agent Markdown Twin" />`
    : "";
  const jsonLdTag = opts.jsonLd ? `\n  ${renderJsonLdScript(opts.jsonLd)}` : "";

  return `<title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}" />
  <link rel="canonical" href="${escapeHtml(opts.canonicalUrl)}" />${robotsMeta}${mdLink}
  <meta property="og:title" content="${escapeHtml(opts.title)}" />
  <meta property="og:description" content="${escapeHtml(opts.description)}" />
  <meta property="og:type" content="${escapeHtml(ogType)}" />
  <meta property="og:url" content="${escapeHtml(opts.canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(opts.title)}" />
  <meta name="twitter:description" content="${escapeHtml(opts.description)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />${jsonLdTag}`;
}

export const SHARED_JUMP_NAV_CSS = `
  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto !important; }
  }
  .scroll-mt-24, section[id], div[id] {
    scroll-margin-top: 84px;
  }
  .page-jump-nav {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 12px 0;
    margin: 0 0 8px;
    border-bottom: 1px solid var(--border);
  }
  .page-jump-label {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--dim);
    margin-right: 4px;
  }
  .page-jump-link {
    display: inline-flex;
    align-items: center;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--muted);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 4px 11px;
    transition: color 0.15s, border-color 0.15s, background 0.15s;
    white-space: nowrap;
  }
  .page-jump-link:hover {
    color: var(--text);
    border-color: var(--border-hover, rgba(255,255,255,0.22));
    background: var(--surface-2);
  }
  .faq-list {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 14px;
    margin-top: 18px;
  }
  .faq-item {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 18px;
  }
  .faq-q {
    font-size: 14.5px;
    font-weight: 700;
    color: var(--text, var(--ink));
    margin-bottom: 6px;
    line-height: 1.35;
  }
  .faq-a {
    font-size: 13.5px;
    color: var(--muted);
    line-height: 1.6;
  }
  @media (max-width: 820px) {
    .faq-list { grid-template-columns: 1fr; }
  }
`;

export function renderPageJumpNav(
  items: JumpNavItem[],
  variant: "dev" | "poly" | "com" = "dev"
): string {
  const links = items
    .map(
      (item) =>
        `<a href="#${escapeHtml(item.id)}" class="page-jump-link">${escapeHtml(item.label)}</a>`
    )
    .join("");
  const extraStyle =
    variant === "com"
      ? ` style="border-bottom-color:var(--border);margin-top:6px;"`
      : "";
  return `<nav class="page-jump-nav" aria-label="On this page"${extraStyle}>
    <span class="page-jump-label">On this page</span>
    ${links}
  </nav>`;
}

export function renderFaqSection(
  faqs: FaqItem[],
  opts?: { id?: string; heading?: string; eyebrow?: string; variant?: "dev" | "poly" | "com" }
): string {
  const id = opts?.id || "faq";
  const heading = opts?.heading || "Frequently Asked Questions";
  const eyebrow = opts?.eyebrow || "FAQ";
  const variant = opts?.variant || "dev";
  const cardCls = variant === "com" ? "faq-item faq-item-com" : "faq-item";
  const sectionStyle =
    variant === "poly"
      ? 'style="margin-top:44px;padding-top:32px;border-top:1px solid var(--border);"'
      : "";
  const headingHtml =
    variant === "com"
      ? `<h2 class="section-h2" style="margin-top:6px;">${escapeHtml(heading)}</h2>`
      : variant === "poly"
        ? `<h2 style="font-size:24px;font-weight:800;letter-spacing:-0.02em;margin-top:6px;">${escapeHtml(heading)}</h2>`
        : `<h2 class="h2" style="margin-top:8px;">${escapeHtml(heading)}</h2>`;

  const itemsHtml = faqs
    .map(
      (faq) => `<article class="${cardCls}">
        <h3 class="faq-q">${escapeHtml(faq.question)}</h3>
        <p class="faq-a">${escapeHtml(faq.answer)}</p>
      </article>`
    )
    .join("\n");

  return `<section id="${escapeHtml(id)}" class="section scroll-mt-24" ${sectionStyle}>
    <div class="eyebrow">${escapeHtml(eyebrow)}</div>
    ${headingHtml}
    <div class="faq-list">
      ${itemsHtml}
    </div>
  </section>`;
}
