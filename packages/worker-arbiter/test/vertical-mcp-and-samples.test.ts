import { describe, it, expect } from "vitest";
import app from "../src/index.js";

const testEnv = {
  ENVIRONMENT: "development",
  ARBITER_PRIVATE_KEY:
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  LIVE_AUTOCOPY_ENABLED: "false"
};

describe("Low-context vertical MCP endpoints and zero-auth ?sample=1 previews", () => {
  it("exposes slim vertical MCP surfaces (/mcp/guard, /mcp/scan, /mcp/escrow) and 404s unknown verticals", async () => {
    const cases = [
      { path: "/mcp/guard", expectedCount: 3, expectedTool: "nullclear_preflight_guard" },
      { path: "/mcp/scan", expectedCount: 3, expectedTool: "nullclear_scan_token" },
      { path: "/mcp/escrow", expectedCount: 4, expectedTool: "nullclear_execute_escrow" }
    ];

    for (const tc of cases) {
      const getRes = await app.fetch(new Request(`https://api.nullclear.dev${tc.path}`), testEnv);
      expect(getRes.status).toBe(200);
      const meta: any = await getRes.json();
      expect(meta.tools.length).toBe(tc.expectedCount);
      expect(meta.tools.map((t: any) => t.name)).toContain(tc.expectedTool);

      const listRes = await app.fetch(
        new Request(`https://api.nullclear.dev${tc.path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
        }),
        testEnv
      );
      expect(listRes.status).toBe(200);
      const listJson: any = await listRes.json();
      expect(listJson.result.tools.length).toBe(tc.expectedCount);
    }

    const badRes = await app.fetch(new Request("https://api.nullclear.dev/mcp/nonexistent"), testEnv);
    expect(badRes.status).toBe(404);

    // Out-of-scope tools/call on a vertical endpoint must be rejected cleanly
    const oosRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp/guard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "nullclear_scan_token", arguments: { chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" } }
        })
      }),
      testEnv
    );
    const oosJson: any = await oosRes.json();
    expect(oosJson.error?.code).toBe(-32601);
  });

  it("returns zero-auth ?sample=1 previews on paid Bazaar routes without weakening strict 402 default", async () => {
    const previewRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard?sample=1"),
      testEnv
    );
    expect(previewRes.status).toBe(200);
    const previewJson: any = await previewRes.json();
    expect(previewJson.sample_preview).toBe(true);
    expect(previewJson.endpoint).toBe("/v1/bazaar/guard");
    expect(previewJson.sample.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");

    // Without ?sample=1, strict HTTP 402 default must remain enforced
    const paidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard"),
      testEnv
    );
    expect(paidRes.status).toBe(402);

    const llms = await (await app.fetch(new Request("https://nullclear.dev/llms.txt"), testEnv)).text();
    expect(llms).toContain("https://api.nullclear.dev/mcp/guard");
    expect(llms).toContain("/v1/bazaar/guard?sample=1");
  });

  it("advertises 1.7.0 across discovery manifests and emits zero UTF-8 mojibake", async () => {
    const mojibakeRx = /â€|Ã¢|Ã°|Â·|\uFFFD/;
    for (const p of ["/.well-known/mcp.json", "/.well-known/mcp/server-card.json", "/mcp/server-card"]) {
      const res = await app.fetch(new Request(`https://api.nullclear.dev${p}`), testEnv);
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toMatch(mojibakeRx);
      const json = JSON.parse(raw);
      expect(json.version).toBe("1.7.0");
      expect(json.verticalEndpoints?.guard).toBe("https://api.nullclear.dev/mcp/guard");
    }

    for (const p of ["/agents.md", "/.well-known/agents.md", "/llms.txt", "/openapi.json", "/.well-known/agent.json"]) {
      const res = await app.fetch(new Request(`https://api.nullclear.dev${p}`), testEnv);
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toMatch(mojibakeRx);
    }
  });
});
