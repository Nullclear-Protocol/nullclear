import { describe, expect, it } from "vitest";
import { validateTargetUrl } from "../src/services/ssrf-guard.js";
import { isTestOrPurgedGatewaySlug } from "../src/routes/gateways.js";

describe("P0 SSRF Guard Hardening & Purged Gateway Filtering", () => {
  it("blocks trailing dots, DNS-rebinding suffixes, numeric IP encodings, CGNAT, and mapped IPv6 in production", () => {
    const malicious = [
      "https://localhost./",
      "https://169.254.169.254.nip.io/latest/meta-data/",
      "https://127.0.0.1.sslip.io/admin",
      "https://10.0.0.1.xip.io/",
      "https://localtest.me/",
      "https://foo.localtest.me/",
      "https://lvh.me/",
      "https://0x7f000001/",
      "https://2130706433/",
      "https://0177.0.0.1/",
      "https://100.64.0.1/",
      "https://224.0.0.1/",
      "https://[::ffff:169.254.169.254]/",
      "https://[::]/",
      "https://[::1]/",
      "https://fd12:3456::1/"
    ];

    for (const url of malicious) {
      const res = validateTargetUrl(url, "production");
      expect(res.allowed, `Expected SSRF block for ${url}`).toBe(false);
    }
  });

  it("allows legitimate public HTTPS URLs in production", () => {
    expect(validateTargetUrl("https://api.coinbase.com/v2/prices/ETH-USD/spot", "production").allowed).toBe(true);
    expect(validateTargetUrl("https://api.nullclear.dev/v1/stats", "production").allowed).toBe(true);
  });

  it("flags purged test/SSRF/spam gateway slugs without blocking real slugs", () => {
    expect(isTestOrPurgedGatewaySlug("ssrf105a")).toBe(true);
    expect(isTestOrPurgedGatewaySlug("ssrf105b")).toBe(true);
    expect(isTestOrPurgedGatewaySlug("test-gw-105")).toBe(true);
    expect(isTestOrPurgedGatewaySlug("nc1189-probe")).toBe(true);
    expect(isTestOrPurgedGatewaySlug("base-token-security")).toBe(true);
    expect(isTestOrPurgedGatewaySlug("api-yjo2x")).toBe(true);
    expect(isTestOrPurgedGatewaySlug("alpha-weather")).toBe(false);
    expect(isTestOrPurgedGatewaySlug("clob-radar-feed")).toBe(false);
  });
});
