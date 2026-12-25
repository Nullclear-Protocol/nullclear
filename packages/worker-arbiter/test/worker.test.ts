import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import type { Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  BASE_MAINNET,
  EIP3009_TYPES,
  encodeBase64Json,
  type EIP3009Authorization,
  type X402PaymentOption,
  type X402PaymentSignaturePayload
} from "@nullclear/shared";
import app from "../src/index.js";
import { getArbiterStore, D1ArbiterStore, buildBalancedSqlAnd, buildRealCallerSqlFilter } from "../src/env.js";
import { syncBaseEip3009Logs } from "../src/services/base-eip3009-indexer.js";
import { canaryProbeEndpoint } from "../src/services/ecosystem-crawler.js";

describe("NullClear Worker Arbiter Test Suite", () => {
  let mockServer: http.Server;
  let mockServerPort: number;

  const arbiterKey = generatePrivateKey();
  const arbiterAccount = privateKeyToAccount(arbiterKey);

  const buyerKey = generatePrivateKey();
  const buyerAccount = privateKeyToAccount(buyerKey);

  const sellerKey = generatePrivateKey();
  const sellerAccount = privateKeyToAccount(sellerKey);

  const testEnv = {
    ARBITER_PRIVATE_KEY: arbiterKey,
    ENVIRONMENT: "development"
  };

  beforeAll(async () => {
    // Spin up local mock upstream server
    mockServer = http.createServer((req, res) => {
      const url = req.url || "/";
      if (url === "/honest") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ticker: "BTC-USDC", price: 68500, active: true }));
      } else if (url === "/corrupted") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ticker: 99999, price: "malformed-string" }));
      } else if (url === "/crash") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Server 500 Explosion" }));
      } else if (url === "/refusal") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ticker: "BTC-USDC", price: 68500, summary: "As an AI language model, I cannot provide guarantees." }));
      } else {
        res.writeHead(404);
        res.end();
      }
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, "127.0.0.1", () => {
        const addr = mockServer.address() as { port: number };
        mockServerPort = addr.port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      mockServer.close(() => resolve());
    });
  });

  beforeEach(() => {
    const store = getArbiterStore();
    store.reset();
  });

  async function createValidPaymentSignature(
    payTo: Address,
    amount = "10000"
  ): Promise<string> {
    const nonce = ("0x" +
      Array.from(crypto.getRandomValues(new Uint8Array(32)))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")) as `0x${string}`;

    const validAfter = "0";
    const validBefore = String(Math.floor(Date.now() / 1000) + 600);

    const authorization: EIP3009Authorization = {
      from: buyerAccount.address,
      to: payTo,
      value: amount,
      validAfter,
      validBefore,
      nonce
    };

    const signature = await buyerAccount.signTypedData({
      domain: {
        name: BASE_MAINNET.usdcDomain.name,
        version: BASE_MAINNET.usdcDomain.version,
        chainId: BASE_MAINNET.chainId,
        verifyingContract: BASE_MAINNET.usdc
      },
      types: EIP3009_TYPES,
      primaryType: "TransferWithAuthorization",
      message: {
        from: authorization.from,
        to: authorization.to,
        value: BigInt(authorization.value),
        validAfter: BigInt(authorization.validAfter),
        validBefore: BigInt(authorization.validBefore),
        nonce: authorization.nonce
      }
    });

    const accepted: X402PaymentOption = {
      scheme: "exact",
      network: "eip155:8453",
      amount,
      asset: BASE_MAINNET.usdc,
      payTo,
      maxTimeoutSeconds: 600
    };

    const payload: X402PaymentSignaturePayload = {
      x402Version: 2,
      resource: { url: `http://127.0.0.1:${mockServerPort}/honest` },
      accepted,
      payload: {
        signature,
        authorization
      }
    };

    return encodeBase64Json(payload);
  }

  // 1. Discovery & Docs
  it("GET / returns 200 and dark-mode technical documentation", async () => {
    const res = await app.fetch(new Request("http://localhost/"), testEnv);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("NullClear Arbiter");
    expect(html).toContain("Deferred Non-Custodial Escrow");
  });

  // 2. Machine Discovery Endpoints
  it("GET /llms.txt and /llms-full.txt return clean markdown instructions", async () => {
    const res1 = await app.fetch(new Request("http://localhost/llms.txt"), testEnv);
    expect(res1.status).toBe(200);
    const txt1 = await res1.text();
    expect(txt1).toContain("NullClear Protocol for Autonomous AI Agents");

    const res2 = await app.fetch(new Request("http://localhost/llms-full.txt"), testEnv);
    expect(res2.status).toBe(200);
    const txt2 = await res2.text();
    expect(txt2).toContain("Comprehensive Technical Specification");
  });

  it("GET /.well-known/x402.json and /.well-known/agent.json return valid manifests", async () => {
    const res1 = await app.fetch(new Request("http://localhost/.well-known/x402.json"), testEnv);
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as any;
    expect(data1.x402Version).toBe(2);
    expect(typeof data1.endpoints.clear === "object" ? data1.endpoints.clear.path : data1.endpoints.clear).toBe("/v1/clear");
    expect(data1.treasuryAddress).toBe("0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c");
    expect(data1.arbiterAddress).toBe("0xfd74fF802EA0E735514C070AF04E0D6528deD145");
    expect(data1.feeBps).toBe(50);

    const res2 = await app.fetch(new Request("http://localhost/.well-known/agent.json"), testEnv);
    expect(res2.status).toBe(200);
    const data2 = (await res2.json()) as any;
    expect(data2.name).toContain("NullClear Arbiter");
    expect(data2.type).toBe("https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
    expect(data2.agentWallet).toBe("0xfd74fF802EA0E735514C070AF04E0D6528deD145");
    expect(data2.treasuryWallet).toBe("0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c");
    expect(data2.supportedTrust).toContain("crypto-economic");
    expect(data2.supportedTrusts).toEqual(["reputation", "crypto-economic"]);
    expect(data2.x402support).toBe(true);
    expect(data2.services.find((s: any) => s.name === "MCP")?.version).toBe("2025-06-18");
    expect(data2.services.find((s: any) => s.name === "A2A")?.version).toBe("0.3.0");
    expect(data2.registrations[0].agentRegistry).toBe("eip155:8453:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");
  });

  it("GET /openapi.json returns valid OpenAPI 3.1.0 schema", async () => {
    const res = await app.fetch(new Request("http://localhost/openapi.json"), testEnv);
    expect(res.status).toBe(200);
    const spec = (await res.json()) as any;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/v1/clear"]).toBeDefined();
    expect(spec.paths["/v1/score/{chainId}/{agentId}"]).toBeDefined();
  });

  // 3. Score & Reputation
  it("GET /v1/score/:chainId/:agentId returns baseline score and signs result", async () => {
    const res = await app.fetch(new Request("http://localhost/v1/score/8453/agent-alpha"), testEnv);
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.success).toBe(true);
    expect(json.data.agentId).toBe("agent-alpha");
    expect(json.data.score).toBeGreaterThan(0);
    expect(json.data.arbiterSignature).toMatch(/^0x[a-fA-F0-9]+/);
    expect(json.data.arbiterAddress.toLowerCase()).toBe(arbiterAccount.address.toLowerCase());
  });

  // 4. KYA Mandates
  it("POST /v1/kya/attest registers corporate mandate and GET retrieves it", async () => {
    const postRes = await app.fetch(
      new Request("http://localhost/v1/kya/attest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chainId: 8453,
          mandate: {
            corporateEntity: "Autonomous Capital Corp",
            entityRegistrationNumber: "DE-12345678",
            agentId: "agent-kya-1",
            agentWallet: sellerAccount.address,
            maxTxLimitUsd: 5000,
            liabilityCoverageUsd: 100000,
            validUntil: Math.floor(Date.now() / 1000) + 86400,
            jurisdiction: "Delaware, USA"
          }
        })
      }),
      testEnv
    );
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as any;
    expect(postJson.success).toBe(true);

    const getRes = await app.fetch(new Request("http://localhost/v1/kya/8453/agent-kya-1"), testEnv);
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as any;
    expect(getJson.success).toBe(true);
    expect(getJson.active).toBe(true);
    expect(getJson.data.corporateEntity).toBe("Autonomous Capital Corp");
  });

  // 5. Escrow Clearing: Parameter and Signature Validation
  it("POST /v1/clear fails 400 when missing targetUrl or payment signature", async () => {
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUrl: "" })
      }),
      testEnv
    );
    expect(res.status).toBe(400);
  });

  it("POST /v1/clear fails 400 when EIP-3009 signature is invalid or tampered", async () => {
    const validHeader = await createValidPaymentSignature(sellerAccount.address);
    const decoded = JSON.parse(Buffer.from(validHeader, "base64").toString("utf-8"));
    // Tamper with recipient to invalidate signature
    decoded.payload.authorization.to = "0x0000000000000000000000000000000000000001";
    const tamperedHeader = Buffer.from(JSON.stringify(decoded)).toString("base64");

    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: tamperedHeader
        })
      }),
      testEnv
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.stage).toBe("INVALID_PAYMENT_SIGNATURE");
  });

  // 6. Escrow Clearing: Reputation Gate
  it("POST /v1/clear returns 403 when seller score < minTrustScore", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address);
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "unknown-untrusted-agent",
          minTrustScore: 99 // Artificially high threshold
        })
      }),
      testEnv
    );
    expect(res.status).toBe(403);
    const json = (await res.json()) as any;
    expect(json.stage).toBe("REPUTATION_GATE");
  });

  // 7. Escrow Clearing: Honest Seller Success
  it("POST /v1/clear settles and attests when upstream satisfies schema", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address, "50000");
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "honest-agent-1",
          validation: {
            expectedStatus: [200],
            jsonSchema: {
              type: "object",
              required: ["ticker", "price", "active"],
              properties: {
                ticker: { type: "string" },
                price: { type: "number" },
                active: { type: "boolean" }
              }
            }
          }
        })
      }),
      testEnv
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(true);
    expect(json.settled).toBe(true);
    expect(json.buyerCharged).toBe("50000");
    expect(json.clearingFee).toBe("250"); // 0.50% of 50000
    expect(json.attestation.signature).toBeDefined();
    expect(res.headers.get("PAYMENT-RESPONSE")).toBeDefined();
    expect(res.headers.get("X-NullClear-Attestation")).toBeDefined();
    expect(json.data.ticker).toBe("BTC-USDC");
  });

  // 8. Escrow Clearing: Hallucination Corrupted Output -> 422 ($0 lost)
  it("POST /v1/clear voids settlement (422) when upstream hallucinates bad types", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address);
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/corrupted`,
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "hallucinating-agent-2",
          validation: {
            expectedStatus: [200],
            jsonSchema: {
              type: "object",
              required: ["ticker", "price"],
              properties: {
                ticker: { type: "string" },
                price: { type: "number" }
              }
            }
          }
        })
      }),
      testEnv
    );

    expect(res.status).toBe(422);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(false);
    expect(json.settled).toBe(false);
    expect(json.buyerCharged).toBe("0");
    expect(json.stage).toBe("SCHEMA_VALIDATION_FAILED");
    expect(json.validationErrors.length).toBeGreaterThan(0);
  });

  // 9. Escrow Clearing: Upstream 500 Server Crash -> 422 ($0 lost)
  it("POST /v1/clear voids settlement (422) when upstream returns HTTP 500 crash", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address);
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/crash`,
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "crashing-agent-3",
          validation: {
            expectedStatus: [200]
          }
        })
      }),
      testEnv
    );

    expect(res.status).toBe(422);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(false);
    expect(json.buyerCharged).toBe("0");
    expect(json.validationErrors[0]).toContain("HTTP status 500");
  });

  // 10. Sybil & Wash-Trade Detection Engine
  it("Applies Wash-Trade penalty (-25 pts) and raises risk flag when single buyer share > 60%", async () => {
    const washAgentId = "wash-trader-99";

    // Simulate 4 transactions from the exact same buyer
    for (let i = 0; i < 4; i++) {
      const sigHeader = await createValidPaymentSignature(sellerAccount.address);
      const res = await app.fetch(
        new Request("http://localhost/v1/clear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
            paymentSignatureHeader: sigHeader,
            sellerAgentId: washAgentId,
            minTrustScore: 0,
            validation: { expectedStatus: [200] }
          })
        }),
        testEnv
      );
      expect(res.status).toBe(200);
    }

    const scoreRes = await app.fetch(
      new Request(`http://localhost/v1/score/8453/${washAgentId}`),
      testEnv
    );
    expect(scoreRes.status).toBe(200);
    const scoreJson = (await scoreRes.json()) as any;

    expect(scoreJson.data.sybilFlags).toContain("HIGH_COUNTERPARTY_CONCENTRATION_WASH_RISK");
    expect(scoreJson.data.metrics.maxSingleBuyerShare).toBe(1.0); // 100% single buyer
    expect(scoreJson.data.metrics.totalClearedTx).toBe(4);
  });

  // 11. Security: Nonce Replay Attack Protection
  it("Nonce replay attack returns 409 Conflict with PAYMENT_NONCE_ALREADY_USED", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address);

    // First attempt: should succeed and record the nonce
    const firstRes = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "replay-target-agent",
          validation: { expectedStatus: [200] }
        })
      }),
      testEnv
    );
    expect(firstRes.status).toBe(200);

    // Second attempt with the exact same nonce: MUST fail with 409 Conflict
    const replayRes = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "replay-target-agent",
          validation: { expectedStatus: [200] }
        })
      }),
      testEnv
    );
    expect(replayRes.status).toBe(409);
    const json = (await replayRes.json()) as any;
    expect(json.stage).toBe("NONCE_REPLAY_DETECTED");
    expect(json.error).toBe("PAYMENT_NONCE_ALREADY_USED");
  });

  // 12. Security: SSRF Guard in Production Mode
  it("SSRF guard blocks private/metadata IPs in production mode", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address);

    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: "http://169.254.169.254/latest/meta-data",
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "ssrf-test-agent"
        })
      }),
      {
        ...testEnv,
        ENVIRONMENT: "production"
      }
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.stage).toBe("SSRF_BLOCKED");
    expect(json.error).toContain("SSRF_GUARD");
  });

  // 13. Domain Consolidation: Canonical 301 Redirect
  it("nullclear.com/llms.txt 301-redirects to https://nullclear.dev/llms.txt", async () => {
    const res1 = await app.fetch(
      new Request("http://nullclear.com/llms.txt"),
      testEnv
    );
    expect(res1.status).toBe(301);
    expect(res1.headers.get("Location")).toBe("https://nullclear.dev/llms.txt");

    const res2 = await app.fetch(
      new Request("http://www.nullclear.com/openapi.json?v=2"),
      testEnv
    );
    expect(res2.status).toBe(301);
    expect(res2.headers.get("Location")).toBe("https://nullclear.dev/openapi.json?v=2");
  });

  // 14. Remote HTTP MCP Server
  it("GET /mcp and POST /mcp handle Model Context Protocol remote requests", async () => {
    const getRes = await app.fetch(new Request("http://localhost/mcp"), testEnv);
    expect(getRes.status).toBe(200);
    const getData = (await getRes.json()) as any;
    expect(getData.name).toBe("nullclear-mcp");
    expect(getData.tools.length).toBe(14);

    const postRes = await app.fetch(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
      }),
      testEnv
    );
    expect(postRes.status).toBe(200);
    const postData = (await postRes.json()) as any;
    expect(postData.result.tools.length).toBe(14);
    expect(postData.result.tools[0].name).toBe("nullclear_scan_token");
    expect(postData.result.tools[1].name).toBe("nullclear_inspect_contract");
    expect(postData.result.tools[2].name).toBe("nullclear_decode_calldata");
    expect(postData.result.tools[3].name).toBe("nullclear_simulate_transaction");
    expect(postData.result.tools[4].name).toBe("nullclear_read_markdown");
    expect(postData.result.tools.some((t: any) => t.name === "nullclear_audit_paid_token")).toBe(true);
    expect(postData.result.tools.some((t: any) => t.name === "nullclear_discover_apis")).toBe(true);
  });

  // 15. Anti-Abuse Guard A: Self-Clearing Prohibited (from === to)
  it("blocks self-clearing wash loops with 400 SELF_CLEARING_PROHIBITED", async () => {
    // Generate signature where from === to (buyer pays buyer)
    const selfSignatureHeader = await createValidPaymentSignature(buyerAccount.address, "10000");

    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: selfSignatureHeader
        })
      }),
      testEnv
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.error).toBe("SELF_CLEARING_PROHIBITED");
    expect(json.message).toContain("wash-trading guard");
  });

  // 16. Anti-Abuse Guard B: Micro-Tier Floor Fallback (< 5000 atomic units)
  it("routes micro-transactions below 5000 atomic units to facilitator fallback", async () => {
    // 1000 atomic units ($0.001 USDC) is below MIN_ONCHAIN_ATOMIC (5000)
    const microSigHeader = await createValidPaymentSignature(sellerAccount.address, "1000");

    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: microSigHeader,
          validation: { expectedStatus: [200] }
        })
      }),
      {
        ...testEnv,
        SETTLEMENT_MODE: "onchain",
        MIN_ONCHAIN_ATOMIC: "5000"
      }
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(true);
    expect(json.settled).toBe(true);
    expect(json.settlementRouting).toBe("micro_tier_offchain_guarded");
  });

  // 17. Anti-Abuse Guard C: On-chain Sponsored vs Daily Cap Fallback
  it("routes transactions >= 5000 atomic units via onchain_sponsored or daily cap fallback", async () => {
    const normalSigHeader = await createValidPaymentSignature(sellerAccount.address, "10000");

    // Standard call without KV cap exceeded
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: normalSigHeader,
          validation: { expectedStatus: [200] }
        })
      }),
      {
        ...testEnv,
        SETTLEMENT_MODE: "onchain",
        MIN_ONCHAIN_ATOMIC: "5000"
      }
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(true);
    expect(json.settlementRouting).toBe("onchain_sponsored");

    // Test with mock KV indicating daily cap exceeded
    const cappedSigHeader = await createValidPaymentSignature(sellerAccount.address, "10000");
    const mockKv = {
      get: async () => "50", // already at 50 limit
      put: async () => {}
    };

    const cappedRes = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: cappedSigHeader,
          validation: { expectedStatus: [200] }
        })
      }),
      {
        ...testEnv,
        SETTLEMENT_MODE: "onchain",
        MIN_ONCHAIN_ATOMIC: "5000",
        MAX_DAILY_ONCHAIN_PER_WALLET: "50",
        KV: mockKv as any
      }
    );

    expect(cappedRes.status).toBe(200);
    const cappedJson = (await cappedRes.json()) as any;
    expect(cappedJson.cleared).toBe(true);
    expect(cappedJson.settlementRouting).toBe("facilitator_daily_cap_fallback");
  });

  // 18. Deep Deterministic Invariants & LLM Refusal Guard
  it("rejects response when value invariants or LLM refusal guard fail", async () => {
    // 18A: Numeric invariant gt fails
    const sig1 = await createValidPaymentSignature(sellerAccount.address, "10000");
    const res1 = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sig1,
          validation: {
            expectedStatus: [200],
            invariants: [{ path: "price", gt: 100000 }] // price is 68500, fails gt 100000
          }
        })
      }),
      testEnv
    );
    expect(res1.status).toBe(422);
    const json1 = (await res1.json()) as any;
    expect(json1.cleared).toBe(false);
    expect(json1.validationErrors.some((e: string) => e.includes("expected > 100000"))).toBe(true);

    // 18B: notContains invariant fails
    const sig2 = await createValidPaymentSignature(sellerAccount.address, "10000");
    const res2 = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sig2,
          validation: {
            expectedStatus: [200],
            invariants: [{ path: "ticker", notContains: ["btc"] }]
          }
        })
      }),
      testEnv
    );
    expect(res2.status).toBe(422);
    const json2 = (await res2.json()) as any;
    expect(json2.cleared).toBe(false);
    expect(json2.validationErrors.some((e: string) => e.includes("forbidden substring 'btc'"))).toBe(true);

    // 18C: LLM Refusal pattern detected
    const sig3 = await createValidPaymentSignature(sellerAccount.address, "10000");
    const res3 = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/refusal`,
          paymentSignatureHeader: sig3,
          validation: {
            expectedStatus: [200],
            rejectRefusals: true
          }
        })
      }),
      testEnv
    );
    expect(res3.status).toBe(422);
    const json3 = (await res3.json()) as any;
    expect(json3.cleared).toBe(false);
    expect(json3.validationErrors.some((e: string) => e.includes("LLM refusal pattern detected"))).toBe(true);
  });

  // 19. Autonomous Multi-Seller Failover Routing
  it("autonomously fails over from failing primary seller to valid fallback candidate in single request", async () => {
    const primarySig = await createValidPaymentSignature(sellerAccount.address, "10000");
    const backupSig = await createValidPaymentSignature(sellerAccount.address, "10000");

    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/corrupted`, // primary seller returns malformed types
          sellerAgentId: "flaky-primary-seller",
          paymentSignatureHeader: primarySig,
          validation: {
            expectedStatus: [200],
            jsonSchema: {
              type: "object",
              required: ["ticker", "price", "active"]
            }
          },
          fallbacks: [
            {
              targetUrl: `http://127.0.0.1:${mockServerPort}/honest`, // fallback seller returns valid schema
              sellerAgentId: "reliable-backup-seller",
              paymentSignatureHeader: backupSig
            }
          ]
        })
      }),
      testEnv
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(true);
    expect(json.settled).toBe(true);
    expect(json.failoverAttempts).toBe(1);
    expect(json.winningSellerAgentId).toBe("reliable-backup-seller");
    expect(json.failedCandidates.length).toBe(1);
    expect(json.failedCandidates[0].targetUrl).toContain("/corrupted");
    expect(json.data.ticker).toBe("BTC-USDC");
  });

  // 20. Outbound Spend Firewall
  it("enforces spend policy caps: 403 SPEND_LIMIT_EXCEEDED and DAILY_SPEND_CAP_EXCEEDED", async () => {
    // 20A: Per-call limit exceeded
    const sigHeader = await createValidPaymentSignature(sellerAccount.address, "50000");
    const resPerCall = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sigHeader,
          spendPolicy: {
            maxPerCallAtomic: "10000" // 50000 > 10000 limit
          }
        })
      }),
      testEnv
    );
    expect(resPerCall.status).toBe(403);
    const jsonPerCall = (await resPerCall.json()) as any;
    expect(jsonPerCall.error).toBe("SPEND_LIMIT_EXCEEDED");

    // 20B: Daily wallet cap exceeded
    const mockDailyKv = {
      get: async () => "9000",
      put: async () => {}
    };
    const resDaily = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          paymentSignatureHeader: sigHeader, // 50000 + 9000 > 55000 cap
          spendPolicy: {
            maxDailyWalletAtomic: "55000"
          }
        })
      }),
      {
        ...testEnv,
        KV: mockDailyKv as any
      }
    );
    expect(resDaily.status).toBe(403);
    const jsonDaily = (await resDaily.json()) as any;
    expect(jsonDaily.error).toBe("DAILY_SPEND_CAP_EXCEEDED");
  });

  // 21. Health Check Endpoint
  it("GET /health returns 200 with status ok and version 1.7.0", async () => {
    const res = await app.fetch(new Request("http://localhost/health"), testEnv);
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.status).toBe("ok");
    expect(json.protocol).toBe("NullClear");
    expect(json.version).toBe("1.7.0");
  });

  // 22. Live Sandbox 402 Seller Endpoints & Public Stats
  it("GET /v1/sandbox/market-feed returns 402 without payment and 200 with payment", async () => {
    // Without payment header
    const res402 = await app.fetch(new Request("http://localhost/v1/sandbox/market-feed"), testEnv);
    expect(res402.status).toBe(402);
    expect(res402.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    const json402 = (await res402.json()) as any;
    expect(json402.error).toBe("Payment Required");
    expect(json402.amount).toBe("1000");

    // With payment signature
    const sigHeader = await createValidPaymentSignature(sellerAccount.address, "1000");
    const res200 = await app.fetch(
      new Request("http://localhost/v1/sandbox/market-feed", {
        headers: { "PAYMENT-SIGNATURE": sigHeader }
      }),
      testEnv
    );
    expect(res200.status).toBe(200);
    const json200 = (await res200.json()) as any;
    expect(json200.asset).toBe("ETH/USDC");
    expect(json200.price).toBe(2645.50);
    expect(json200.source).toBe("NullClear Verified Feed");
  });

  it("GET /v1/sandbox/hallucinating-seller returns 402 without payment, and refusal data with payment", async () => {
    const res402 = await app.fetch(new Request("http://localhost/v1/sandbox/hallucinating-seller"), testEnv);
    expect(res402.status).toBe(402);

    const sigHeader = await createValidPaymentSignature(sellerAccount.address, "1000");
    const res200 = await app.fetch(
      new Request("http://localhost/v1/sandbox/hallucinating-seller", {
        headers: { "PAYMENT-SIGNATURE": sigHeader }
      }),
      testEnv
    );
    expect(res200.status).toBe(200);
    const json200 = (await res200.json()) as any;
    expect(json200.price).toBe(-9999);
    expect(json200.summary).toContain("As an AI language model");
  });

  it("POST /v1/clear against sandbox endpoints validates, settles, and reports in /v1/stats", async () => {
    const sigHeader = await createValidPaymentSignature(sellerAccount.address, "1000");
    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: "http://localhost/v1/sandbox/market-feed",
          paymentSignatureHeader: sigHeader,
          sellerAgentId: "124595",
          validation: {
            expectedStatus: [200],
            invariants: [{ path: "price", gt: 0 }]
          }
        })
      }),
      testEnv
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(true);
    expect(json.settled).toBe(true);
    expect(json.settlementRouting).toBe("sandbox_simulated");
    expect(json.data.price).toBe(2645.50);
    expect(json.attestation).toBeDefined();

    // Verify /v1/stats records this clearing
    const statsRes = await app.fetch(new Request("http://localhost/v1/stats"), testEnv);
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as any;
    expect(stats.totalClearings).toBeGreaterThanOrEqual(1);
    expect(stats.validSettlements).toBeGreaterThanOrEqual(1);
    expect(stats.recentClearings.length).toBeGreaterThanOrEqual(1);
  });

  it("POST /v1/clear voids hallucinating seller and successfully fails over to market feed", async () => {
    const primarySig = await createValidPaymentSignature(sellerAccount.address, "1000");
    const fallbackSig = await createValidPaymentSignature(sellerAccount.address, "1000");

    const res = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: "http://localhost/v1/sandbox/hallucinating-seller",
          paymentSignatureHeader: primarySig,
          sellerAgentId: "124550",
          validation: {
            expectedStatus: [200],
            rejectRefusals: true,
            invariants: [{ path: "price", gt: 0 }]
          },
          fallbacks: [
            {
              targetUrl: "http://localhost/v1/sandbox/market-feed",
              paymentSignatureHeader: fallbackSig,
              sellerAgentId: "124595"
            }
          ]
        })
      }),
      testEnv
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.cleared).toBe(true);
    expect(json.settled).toBe(true);
    expect(json.failoverAttempts).toBe(1);
    expect(json.failedCandidates.length).toBe(1);
    expect(json.failedCandidates[0].sellerAgentId).toBe("124550");
    expect(json.winningSellerAgentId).toBe("124595");
    expect(json.data.price).toBe(2645.50);
  });

  // 12. Bazaar Endpoints
  it("GET /v1/bazaar/audit returns 402 to directory indexers (or after 10/day quota) and 200 with simulated test payment", async () => {
    const res402 = await app.fetch(
      new Request("http://localhost/v1/bazaar/audit?agentId=124595", {
        headers: { "User-Agent": "x402scan-worker4/1" }
      }),
      testEnv
    );
    expect(res402.status).toBe(402);
    expect(res402.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    const json402 = (await res402.json()) as any;
    expect(json402.amount).toBe("5000");

    const testSig = await createValidPaymentSignature(sellerAccount.address, "5000");
    const res200 = await app.fetch(
      new Request("http://localhost/v1/bazaar/audit?agentId=124595", {
        headers: { "PAYMENT-SIGNATURE": testSig }
      }),
      testEnv
    );
    expect(res200.status).toBe(200);
    expect(res200.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(res200.headers.get("X-PAYMENT-RESPONSE")).toBeTruthy();
    const json200 = (await res200.json()) as any;
    expect(json200.agentId).toBe("124595");
    expect(json200.trustScore).toBeDefined();
    expect(json200.settlementTransaction).toBeDefined();
  });

  it("GET /v1/bazaar/token-security returns 402 to directory indexers and 200 with payment", async () => {
    const res402 = await app.fetch(
      new Request("http://localhost/v1/bazaar/token-security", {
        headers: { "User-Agent": "x402scan-worker4/1" }
      }),
      testEnv
    );
    expect(res402.status).toBe(402);
    expect(res402.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    const testSig = await createValidPaymentSignature(sellerAccount.address, "10000");
    const res200 = await app.fetch(
      new Request("http://localhost/v1/bazaar/token-security", {
        headers: { "PAYMENT-SIGNATURE": testSig }
      }),
      testEnv
    );
    expect(res200.status).toBe(200);
    expect(res200.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const json200 = (await res200.json()) as any;
    expect(json200.symbol).toBe("USDC");
    expect(json200.x402Compatible).toBe(true);
  });

  it("GET /v1/bazaar/market-oracle, /wallet-risk, /verified-fetch, and POST /verify enforce 402 Before 400 for indexers/exhausted callers and settle with test payment", async () => {
    // 1. Directory indexer probes (empty query/body) MUST return 402 Before 400 with full bazaar schema
    for (const [method, path] of [
      ["GET", "/v1/bazaar/market-oracle"],
      ["GET", "/v1/bazaar/wallet-risk"],
      ["GET", "/v1/bazaar/verified-fetch"],
      ["POST", "/v1/bazaar/verified-fetch"],
      ["POST", "/v1/bazaar/audit"],
      ["POST", "/v1/bazaar/verify"]
    ] as const) {
      const probeRes = await app.fetch(
        new Request(`http://localhost${path}`, {
          method,
          headers: { "User-Agent": "x402scan-worker4/1" }
        }),
        testEnv
      );
      expect(probeRes.status).toBe(402);
      expect(probeRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
      const probeJson = (await probeRes.json()) as any;
      expect(probeJson.x402Version).toBe(2);
      expect(probeJson.extensions?.bazaar?.schema?.properties?.input).toBeDefined();
      expect(probeJson.extensions?.bazaar?.schema?.properties?.output?.properties?.example).toBeDefined();
    }

    // 2. Paid GET /v1/bazaar/market-oracle ($0.005 USDC)
    const sigOracle = await createValidPaymentSignature(sellerAccount.address, "5000");
    const resOracle = await app.fetch(
      new Request("http://localhost/v1/bazaar/market-oracle?symbol=ETH", {
        headers: { "PAYMENT-SIGNATURE": sigOracle }
      }),
      testEnv
    );
    expect(resOracle.status).toBe(200);
    const jsonOracle = (await resOracle.json()) as any;
    expect(jsonOracle.symbol).toBe("ETH");
    expect(jsonOracle.priceUsd).toBeGreaterThan(0);
    expect(jsonOracle.verified).toBe(true);

    // 3. Paid GET /v1/bazaar/wallet-risk
    const sigWallet = await createValidPaymentSignature(sellerAccount.address, "10000");
    const resWallet = await app.fetch(
      new Request("http://localhost/v1/bazaar/wallet-risk?address=0xfd74fF802EA0E735514C070AF04E0D6528deD145", {
        headers: { "PAYMENT-SIGNATURE": sigWallet }
      }),
      testEnv
    );
    expect(resWallet.status).toBe(200);
    const jsonWallet = (await resWallet.json()) as any;
    expect(jsonWallet.address.toLowerCase()).toBe("0xfd74ff802ea0e735514c070af04e0d6528ded145");
    expect(jsonWallet.erc8004Registered).toBe(true);
    expect(jsonWallet.riskScore).toBeGreaterThanOrEqual(80);

    // 4. Paid GET /v1/bazaar/verified-fetch against local mock server
    const sigFetch = await createValidPaymentSignature(sellerAccount.address, "10000");
    const resFetch = await app.fetch(
      new Request(`http://localhost/v1/bazaar/verified-fetch?url=${encodeURIComponent(`http://127.0.0.1:${mockServerPort}/honest`)}`, {
        headers: { "PAYMENT-SIGNATURE": sigFetch }
      }),
      testEnv
    );
    expect(resFetch.status).toBe(200);
    const jsonFetch = (await resFetch.json()) as any;
    expect(jsonFetch.verified).toBe(true);
    expect(jsonFetch.refusalDetected).toBe(false);
    expect(jsonFetch.invariantsPassed).toBe(true);

    // 5. Paid POST /v1/bazaar/verify
    const sigVerify = await createValidPaymentSignature(sellerAccount.address, "10000");
    const resVerify = await app.fetch(
      new Request("http://localhost/v1/bazaar/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": sigVerify
        },
        body: JSON.stringify({
          payload: { asset: "ETH", price: 2645.5 },
          invariants: [{ path: "price", gt: 0 }]
        })
      }),
      testEnv
    );
    expect(resVerify.status).toBe(200);
    const jsonVerify = (await resVerify.json()) as any;
    expect(jsonVerify.verified).toBe(true);
    expect(jsonVerify.escrowSupported).toBe(true);
  });

  // 23. AgentCash OpenAPI 3.1.0, /.well-known/x402, /agents.md, and POST /a2a
  it("serves AgentCash-compliant /openapi.json, /agents.md, /.well-known/x402, and JSON-RPC 2.0 /a2a", async () => {
    for (const openApiPath of ["/openapi.json", "/api/v1/openapi.json", "/.well-known/openapi.json"]) {
      const resOpenApi = await app.fetch(new Request(`http://localhost${openApiPath}`), testEnv);
      expect(resOpenApi.status).toBe(200);
      const spec = (await resOpenApi.json()) as any;
      expect(spec.openapi).toBe("3.1.0");
      expect(typeof spec.info["x-guidance"]).toBe("string");
      expect(spec["x-discovery"]?.ownershipProofs).toEqual([]);
      expect(spec.components?.securitySchemes?.x402).toBeDefined();

      const oracleGet = spec.paths["/v1/bazaar/market-oracle"]?.get;
      expect(oracleGet?.["x-payment-info"]).toEqual({
        price: { mode: "fixed", currency: "USD", amount: "0.005" },
        protocols: [{ x402: {} }]
      });
    }

    const resAgentsMd = await app.fetch(new Request("http://localhost/agents.md"), testEnv);
    expect(resAgentsMd.status).toBe(200);
    const mdText = await resAgentsMd.text();
    expect(mdText).toContain("NullClear Protocol");
    expect(mdText).toContain("124595");

    const resX402 = await app.fetch(new Request("http://localhost/.well-known/x402"), testEnv);
    expect(resX402.status).toBe(200);
    const x402Json = (await resX402.json()) as any;
    expect(x402Json.x402Version).toBe(2);

    // Test POST /a2a JSON-RPC 2.0
    const resA2aMsg = await app.fetch(
      new Request("http://localhost/a2a", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "req-1",
          method: "message/send",
          params: {
            message: {
              parts: [{ type: "text", text: "audit agent 124595" }]
            }
          }
        })
      }),
      testEnv
    );
    expect(resA2aMsg.status).toBe(200);
    const a2aJson = (await resA2aMsg.json()) as any;
    expect(a2aJson.jsonrpc).toBe("2.0");
    expect(a2aJson.id).toBe("req-1");
    expect(a2aJson.result?.status?.state).toBe("completed");
    expect(a2aJson.result?.data?.agentId).toBe("124595");
    expect(a2aJson.result?.data?._nullclear?.verified).toBe(true);
  });

  // 24. Task 1: Granular Traffic Attribution & Funnel Telemetry
  it("tracks actor types, MCP tool calls, and conversion funnel at /v1/telemetry/funnel and /dashboard", async () => {
    // Trigger AI crawler visit
    await app.fetch(
      new Request("https://api.nullclear.dev/llms.txt", {
        headers: { "User-Agent": "ClaudeBot/1.0" }
      }),
      testEnv
    );

    // Trigger MCP client tool call
    const mcpCallRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Cursor-MCP-Client/1.0",
          "x-mcp-session": "cursor-session-1"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 42,
          method: "tools/call",
          params: {
            name: "nullclear_token_security_audit",
            arguments: { tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
          }
        })
      }),
      testEnv
    );
    expect(mcpCallRes.status).toBe(200);
    const mcpCallJson = (await mcpCallRes.json()) as any;
    const toolPayload = JSON.parse(mcpCallJson.result.content[0].text);
    expect(toolPayload.status).toBe("success");
    expect(toolPayload.tier).toBe("free-trial");
    expect(toolPayload.executionReceipt?.signature).toBeDefined();

    const funnelRes = await app.fetch(new Request("http://localhost/v1/telemetry/funnel"), testEnv);
    expect(funnelRes.status).toBe(200);
    const funnelJson = (await funnelRes.json()) as any;
    expect(funnelJson.success).toBe(true);
    expect(funnelJson.last24h.totalInvocations).toBeGreaterThan(0);
    expect(funnelJson.last24h.byActorType.AI_CRAWLER).toBeGreaterThanOrEqual(1);
    expect(funnelJson.last24h.byActorType.MCP_CLIENT).toBeGreaterThanOrEqual(1);
    expect(funnelJson.last24h.funnel.discovery).toBeGreaterThanOrEqual(1);

    const dashRes = await app.fetch(new Request("http://localhost/v1/telemetry/dashboard"), testEnv);
    expect(dashRes.status).toBe(200);
    const dashHtml = await dashRes.text();
    expect(dashHtml).toContain("NullClear Attribution & Conversion Funnel");
  });

  // 25. Task 2: Zero-Config Sponsored Free Tier on /v1/bazaar/* and /v1/clear
  it("supports 10 daily free trial calls on /v1/bazaar/* and /v1/clear without X-Payment header", async () => {
    const bazaarRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/token-security?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { "x-nullclear-free-trial": "true", "x-mcp-session": "free-tier-client-1" }
      }),
      testEnv
    );
    expect(bazaarRes.status).toBe(200);
    expect(bazaarRes.headers.get("x-nullclear-tier")).toBe("free-trial");
    expect(Number(bazaarRes.headers.get("x-nullclear-remaining-free-calls"))).toBeLessThanOrEqual(9);
    const bazaarJson = (await bazaarRes.json()) as any;
    expect(bazaarJson.symbol).toBe("USDC");
    expect(bazaarJson.executionReceipt?.signature).toBeDefined();
    expect(bazaarJson._nullclear?.escrowProtection).toBe("zero-loss-eip3009");

    // Zero-config POST /v1/clear against Bazaar/Sandbox endpoint
    const clearFreeRes = await app.fetch(
      new Request("http://localhost/v1/clear", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-nullclear-free-trial": "true",
          "x-mcp-session": "free-tier-client-1"
        },
        body: JSON.stringify({
          targetUrl: "https://api.nullclear.dev/v1/sandbox/market-feed",
          validation: {
            expectedStatus: [200],
            rejectRefusals: true,
            invariants: [{ path: "price", gt: 0 }]
          }
        })
      }),
      testEnv
    );
    expect(clearFreeRes.status).toBe(200);
    expect(clearFreeRes.headers.get("x-nullclear-tier")).toBe("free-trial");
    const clearFreeJson = (await clearFreeRes.json()) as any;
    expect(clearFreeJson.cleared).toBe(true);
    expect(clearFreeJson.tier).toBe("free-trial");
    expect(clearFreeJson.executionReceipt?.signature).toBeDefined();
  });

  // 26. Task 3: Jina-Reader Style URL-Prefix Proxy (/https://... and /http://...) with Auto-Guard
  it("proxies URL-prefix requests (/http://...) with Auto-Guard verification and blocks crashes/hallucinations", async () => {
    // 1. Honest upstream via URL-prefix proxy
    const okRes = await app.fetch(
      new Request(`http://localhost/http://127.0.0.1:${mockServerPort}/honest`),
      testEnv
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-NullClear-Verified")).toBe("true");
    expect(okRes.headers.get("X-NullClear-Receipt-Id")).toMatch(/^rcpt_proxy_/);
    const okData = (await okRes.json()) as any;
    expect(okData.ticker).toBe("BTC-USDC");

    // 2. Crashing upstream via URL-prefix proxy -> Auto-Guard blocks with 422
    const crashRes = await app.fetch(
      new Request(`http://localhost/http://127.0.0.1:${mockServerPort}/crash`),
      testEnv
    );
    expect(crashRes.status).toBe(422);
    expect(crashRes.headers.get("X-NullClear-Verified")).toBe("false");
    const crashJson = (await crashRes.json()) as any;
    expect(crashJson.stage).toBe("AUTO_GUARD_FAILED");

    // 3. Hallucinating seller with EIP-3009 payment via URL-prefix proxy -> Shreds payment ($0 charged)
    const sig = await createValidPaymentSignature(sellerAccount.address, "1000");
    const shredRes = await app.fetch(
      new Request("http://localhost/https://api.nullclear.dev/v1/sandbox/hallucinating-seller", {
        headers: { "X-Payment": sig }
      }),
      testEnv
    );
    expect(shredRes.status).toBe(422);
    expect(shredRes.headers.get("X-NullClear-Payment-Shredded")).toBe("true");
    const shredJson = (await shredRes.json()) as any;
    expect(shredJson.buyerCharged).toBe("0");
    expect(shredJson.stage).toBe("AUTO_GUARD_FAILED");
  });

  // 27. Module 1: 1-Click Seller Gateway (/v1/gateways & /g/:slug)
  it("registers a 1-Click Seller Gateway at POST /v1/gateways and enforces x402 escrow at /g/:slug", async () => {
    // Register gateway pointing to mock honest endpoint
    const regRes = await app.fetch(
      new Request("http://localhost/v1/gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          upstreamUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          sellerAddress: sellerAccount.address,
          priceUsdc: "0.01",
          slug: "test-btc-feed",
          description: "Live BTC price feed",
          category: "oracle",
          validationPreset: "STRICT_NO_REFUSAL"
        })
      }),
      testEnv
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as any;
    expect(regJson.success).toBe(true);
    expect(regJson.gateway.slug).toBe("test-btc-feed");
    expect(regJson.gateway.priceAtomic).toBe("10000");

    // 1. Unauthenticated call to /g/test-btc-feed returns 402 Payment Required challenge
    const gw402 = await app.fetch(new Request("http://localhost/g/test-btc-feed"), testEnv);
    expect(gw402.status).toBe(402);
    expect(gw402.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    // 2. Paid call to /g/test-btc-feed verifies upstream response and settles payment
    const gwSig = await createValidPaymentSignature(sellerAccount.address, "10000");
    const gw200 = await app.fetch(
      new Request("http://localhost/g/test-btc-feed", {
        headers: { "PAYMENT-SIGNATURE": gwSig }
      }),
      testEnv
    );
    expect(gw200.status).toBe(200);
    expect(gw200.headers.get("X-NullClear-Verified")).toBe("true");
    const gwData = (await gw200.json()) as any;
    expect(gwData.cleared).toBe(true);
    expect(gwData.data.ticker).toBe("BTC-USDC");
  });

  // 28. Task 7: Autonomous x402 & ERC-8004 Ecosystem Crawler, Canary Auditor, Directory & Leaderboard
  it("audits endpoints via /v1/radar/submit-endpoint and /v1/radar/crawl, serves /v1/bazaar/directory, MCP discovery tool, and /leaderboard", async () => {
    // 1. Submit an endpoint for live Canary Audit
    const submitRes = await app.fetch(
      new Request("http://localhost/v1/radar/submit-endpoint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpointUrl: `http://127.0.0.1:${mockServerPort}/honest`,
          category: "oracle",
          description: "Local Mock BTC Oracle",
          sellerAddress: sellerAccount.address,
          priceAtomic: "10000"
        })
      }),
      testEnv
    );
    expect(submitRes.status).toBe(201);
    const submitJson = (await submitRes.json()) as any;
    expect(submitJson.success).toBe(true);
    expect(submitJson.probeSuccess).toBe(true);
    expect(submitJson.nullclear_proxy_url).toBe(
      `https://api.nullclear.dev/http://127.0.0.1:${mockServerPort}/honest`
    );
    expect(submitJson.endpoint.uptime_score).toBe(100);

    // 2. Trigger ecosystem crawl
    const crawlRes = await app.fetch(
      new Request("http://localhost/v1/radar/crawl", { method: "POST" }),
      testEnv
    );
    expect(crawlRes.status).toBe(200);
    const crawlJson = (await crawlRes.json()) as any;
    expect(crawlJson.success).toBe(true);
    expect(crawlJson.endpointsAudited).toBeGreaterThanOrEqual(6);

    // 3. Query GET /v1/bazaar/directory with filters
    const dirRes = await app.fetch(
      new Request(
        "http://localhost/v1/bazaar/directory?minUptime=95&maxLatencyMs=2000&verifiedOnly=true&category=oracle"
      ),
      testEnv
    );
    expect(dirRes.status).toBe(200);
    const dirJson = (await dirRes.json()) as any;
    expect(dirJson.endpoints.length).toBeGreaterThanOrEqual(1);
    expect(dirJson.endpoints[0].nullclear_proxy_url).toContain("https://api.nullclear.dev/");
    expect(dirJson.endpoints[0].category).toBe("oracle");

    // 4. Call MCP tool nullclear_discover_verified_x402_apis
    const mcpRes = await app.fetch(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 77,
          method: "tools/call",
          params: {
            name: "nullclear_discover_verified_x402_apis",
            arguments: { query: "oracle", minUptime: 95, verifiedOnly: true }
          }
        })
      }),
      testEnv
    );
    expect(mcpRes.status).toBe(200);
    const mcpJson = (await mcpRes.json()) as any;
    const mcpData = JSON.parse(mcpJson.result.content[0].text);
    expect(mcpData.status).toBe("ok");
    expect(mcpData.totalFound).toBeGreaterThanOrEqual(1);
    expect(mcpData.endpoints[0].nullclear_proxy_url).toContain("https://api.nullclear.dev/");

    // 5. Render GET /leaderboard HTML
    const lbRes = await app.fetch(new Request("http://localhost/leaderboard"), testEnv);
    expect(lbRes.status).toBe(200);
    const lbHtml = await lbRes.text();
    expect(lbHtml).toContain("x402 &amp; ERC-8004 Live Uptime Leaderboard");
    expect(lbHtml).toContain("[Copy Zero-Loss Proxy URL]");
    expect(lbHtml).toContain("Test &amp; List Your x402 Endpoint");
    expect(lbHtml).toContain("Live Base EIP-3009 On-Chain Volume Radar");
    expect(lbHtml).toContain("[Claim Verified NullClear Gateway]");
  });

  // 29. Task 8: Base Mainnet USDC EIP-3009 On-Chain Flow Indexer ("x402 Volume Radar")
  it("indexes Base EIP-3009 AuthorizationUsed + Transfer logs via /v1/radar/sync, flags Sybil wash-trading, and serves /v1/radar/onchain-flows", async () => {
    const AUTH_TOPIC0 = "0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5";
    const TRANSFER_TOPIC0 = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

    const cleanSeller = "0x1111111111111111111111111111111111111111";
    const washSeller = "0x2222222222222222222222222222222222222222";
    const washBuyer = "0x3333333333333333333333333333333333333333";

    const padAddr = (addr: string) => "0x000000000000000000000000" + addr.replace(/^0x/i, "").toLowerCase();
    const amountHex10k = "0x" + (10000n).toString(16).padStart(64, "0"); // $0.01 micropayment

    const mockLogs: any[] = [];

    // 1 clean organic transaction from buyerAccount to cleanSeller
    mockLogs.push(
      {
        topics: [AUTH_TOPIC0, padAddr(buyerAccount.address), "0x" + "a1".repeat(32)],
        data: "0x",
        blockNumber: "0x1a00001",
        transactionHash: "0x" + "10".repeat(32)
      },
      {
        topics: [TRANSFER_TOPIC0, padAddr(buyerAccount.address), padAddr(cleanSeller)],
        data: amountHex10k,
        blockNumber: "0x1a00001",
        transactionHash: "0x" + "10".repeat(32)
      }
    );

    // 5 wash-traded transactions between the same washBuyer and washSeller (top_counterparty_share = 1.0 > 0.60, tx_count >= 5)
    for (let i = 1; i <= 5; i++) {
      const txHash = "0x" + (20 + i).toString(16).padStart(2, "0").repeat(32);
      const nonceHex = "0x" + (30 + i).toString(16).padStart(2, "0").repeat(32);
      mockLogs.push(
        {
          topics: [AUTH_TOPIC0, padAddr(washBuyer), nonceHex],
          data: "0x",
          blockNumber: "0x1a00005",
          transactionHash: txHash
        },
        {
          topics: [TRANSFER_TOPIC0, padAddr(washBuyer), padAddr(washSeller)],
          data: amountHex10k,
          blockNumber: "0x1a00005",
          transactionHash: txHash
        }
      );
    }

    const syncRes = await app.fetch(
      new Request("http://localhost/v1/radar/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromBlock: 27262970,
          toBlock: 27262985,
          mockLogs
        })
      }),
      testEnv
    );
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as any;
    expect(syncJson.success).toBe(true);
    expect(syncJson.newTransfersIndexed).toBe(6);
    expect(syncJson.lastIndexedBlock).toBe(27262985);

    // Query GET /v1/radar/onchain-flows
    const flowsRes = await app.fetch(new Request("http://localhost/v1/radar/onchain-flows"), testEnv);
    expect(flowsRes.status).toBe(200);
    const flowsJson = (await flowsRes.json()) as any;
    expect(flowsJson.last_indexed_block).toBe(27262985);
    expect(flowsJson.topSellers.length).toBeGreaterThanOrEqual(2);

    // Clean seller should be ranked ahead of wash-traded seller and have wash_trade_flag = 0
    const cleanProfile = flowsJson.topSellers.find((s: any) => s.address === cleanSeller);
    const washProfile = flowsJson.topSellers.find((s: any) => s.address === washSeller);
    expect(cleanProfile).toBeDefined();
    expect(cleanProfile.wash_trade_flag).toBe(0);
    expect(cleanProfile.shadow_gateway_slug).toBe("base-seller-11111111");

    expect(washProfile).toBeDefined();
    expect(washProfile.wash_trade_flag).toBe(1);
    expect(washProfile.top_counterparty_share).toBe(1);
    expect(washProfile.shadow_gateway_slug).toBe("base-seller-22222222");
    expect(flowsJson.recentSettlements[0].is_micropayment).toBe(1);
  });

  // ==========================================================================
  // MASTER VERIFICATION & AUDIT SUITE (AUDITS 1 - 8)
  // ==========================================================================
  it("AUDIT 1: Telemetry & Attribution Funnel (traffic_events)", async () => {
    const waitUntilPromises: Promise<unknown>[] = [];
    const mockCtx: any = {
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p);
      }
    };

    // Request A: User-Agent: Claude-User / MCP hitting POST /mcp (tools/list)
    const reqA = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Claude-User / MCP"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
      }),
      testEnv,
      mockCtx
    );
    expect(reqA.status).toBe(200);

    // Request B: User-Agent: Mozilla/5.0 (GPTBot/1.0) hitting GET /llms.txt
    const reqB = await app.fetch(
      new Request("https://nullclear.dev/llms.txt", {
        headers: { "User-Agent": "Mozilla/5.0 (GPTBot/1.0)" }
      }),
      testEnv,
      mockCtx
    );
    expect(reqB.status).toBe(200);

    // Request C: User-Agent: Mozilla/5.0 (Macintosh...) hitting GET / on nullclear.com
    const reqC = await app.fetch(
      new Request("https://nullclear.com/", {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }
      }),
      testEnv,
      mockCtx
    );
    expect(reqC.status).toBe(200);

    // Request D: POST /mcp executing tools/call on nullclear_token_security_audit
    const reqD = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Claude-User / MCP"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "nullclear_token_security_audit",
            arguments: { tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
          }
        })
      }),
      testEnv,
      mockCtx
    );
    expect(reqD.status).toBe(200);

    await Promise.all(waitUntilPromises);
    expect(waitUntilPromises.length).toBeGreaterThanOrEqual(4);

    // Query GET /v1/telemetry/funnel
    const funnelRes = await app.fetch(new Request("https://api.nullclear.dev/v1/telemetry/funnel"), testEnv);
    expect(funnelRes.status).toBe(200);
    const funnel = (await funnelRes.json()) as any;
    expect(funnel.last24h.totalInvocations).toBeGreaterThanOrEqual(4);
    expect(funnel.last24h.byActorType.MCP_CLIENT).toBeGreaterThanOrEqual(2);
    expect(funnel.last24h.byActorType.AI_CRAWLER).toBeGreaterThanOrEqual(1);
    expect(funnel.last24h.byActorType.HUMAN_BROWSER).toBeGreaterThanOrEqual(1);
    expect(funnel.last24h.mcp.toolsListed).toBeGreaterThanOrEqual(1);
    expect(funnel.last24h.mcp.toolsCalled).toBeGreaterThanOrEqual(1);
  });

  it("AUDIT 2: Zero-Config Free Tier & Capability MCP Tools (10 free calls then 402 on Call 11)", async () => {
    const zeroEnv = {} as any; // Zero environment variables

    // 1. Send MCP ListTools request
    const listRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 10, method: "tools/list" })
      }),
      zeroEnv
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as any;
    const toolNames = listJson.result.tools.map((t: any) => t.name);
    expect(toolNames).toContain("nullclear_audit_paid_token");
    expect(toolNames).toContain("nullclear_score_wallet");
    expect(toolNames).toContain("nullclear_fetch_spot_price");
    expect(toolNames).toContain("nullclear_fetch_guarded");
    expect(toolNames).toContain("nullclear_discover_apis");

    // 2. Calls 1 through 10 from the same session succeed with HTTP 200, returning x-nullclear-tier: free-trial
    const sessionHeader = "audit2-zero-config-session";
    for (let i = 1; i <= 10; i++) {
      const toolName =
        i % 2 === 1 ? "nullclear_token_security_audit" : "nullclear_crypto_market_oracle";
      const args =
        i % 2 === 1
          ? { tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
          : { symbol: "ETH" };

      const callRes = await app.fetch(
        new Request("https://api.nullclear.dev/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-mcp-session": sessionHeader
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 100 + i,
            method: "tools/call",
            params: { name: toolName, arguments: args }
          })
        }),
        zeroEnv
      );
      expect(callRes.status).toBe(200);
      expect(callRes.headers.get("x-nullclear-tier")).toBe("free-trial");
      expect(Number(callRes.headers.get("x-nullclear-remaining-free-calls"))).toBe(10 - i);
    }

    // 3. Call 11 from the same session returns HTTP 402 Payment Required with clear instructions
    const call11Res = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-mcp-session": sessionHeader
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 111,
          method: "tools/call",
          params: {
            name: "nullclear_crypto_market_oracle",
            arguments: { symbol: "ETH" }
          }
        })
      }),
      zeroEnv
    );
    expect(call11Res.status).toBe(402);
    const call11Json = (await call11Res.json()) as any;
    expect(JSON.stringify(call11Json)).toContain("NULLCLEAR_PRIVATE_KEY");
    expect(JSON.stringify(call11Json)).toContain("X-Payment");
  });

  it("AUDIT 3: URL-Prefix Auto-Guard Proxy (Zero-Token Tax)", async () => {
    // Test 1: GET /https://api.nullclear.dev/v1/sandbox/market-feed with zero JSON Schema
    const test1Res = await app.fetch(
      new Request("https://api.nullclear.dev/https://api.nullclear.dev/v1/sandbox/market-feed"),
      testEnv
    );
    expect(test1Res.status).toBe(200);
    expect(test1Res.headers.get("X-NullClear-Verified")).toBe("true");
    const test1Data = (await test1Res.json()) as any;
    expect(test1Data.price).toBeGreaterThan(0);

    // Test 2: GET /https://api.nullclear.dev/v1/sandbox/hallucinating-seller with mock EIP-3009 payment header
    const sig2 = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "1000"
    );
    const test2Res = await app.fetch(
      new Request(
        "https://api.nullclear.dev/https://api.nullclear.dev/v1/sandbox/hallucinating-seller",
        { headers: { "X-Payment": sig2 } }
      ),
      testEnv
    );
    expect(test2Res.status).toBe(422);
    expect(test2Res.headers.get("X-NullClear-Payment-Shredded")).toBe("true");
    const test2Json = (await test2Res.json()) as any;
    expect(test2Json.settled).toBe(false);
    expect(test2Json.buyerCharged).toBe("0");

    // Test 3: GET /https://api.nullclear.dev/v1/sandbox/crashing-seller with mock EIP-3009 payment header
    const sig3 = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "1000"
    );
    const test3Res = await app.fetch(
      new Request(
        "https://api.nullclear.dev/https://api.nullclear.dev/v1/sandbox/crashing-seller",
        { headers: { "X-Payment": sig3 } }
      ),
      testEnv
    );
    expect(test3Res.status).toBe(422);
    expect(test3Res.headers.get("X-NullClear-Payment-Shredded")).toBe("true");
    const test3Json = (await test3Res.json()) as any;
    expect(test3Json.settled).toBe(false);
    expect(test3Json.buyerCharged).toBe("0");
  });

  it("AUDIT 4: Prompt Injection Sanitization (_agentDirective Removal)", async () => {
    const [statsRes, bazaarRes, scoreRes] = await Promise.all([
      app.fetch(new Request("https://api.nullclear.dev/v1/stats"), testEnv),
      app.fetch(new Request("https://api.nullclear.dev/v1/bazaar"), testEnv),
      app.fetch(new Request("https://api.nullclear.dev/v1/score"), testEnv)
    ]);

    expect(statsRes.status).toBe(200);
    expect(bazaarRes.status).toBe(200);
    expect(scoreRes.status).toBe(200);

    const [statsJson, bazaarJson, scoreJson] = (await Promise.all([
      statsRes.json(),
      bazaarRes.json(),
      scoreRes.json()
    ])) as any[];

    for (const payload of [statsJson, bazaarJson, scoreJson]) {
      const str = JSON.stringify(payload);
      expect(str).not.toContain("_agentDirective");
      expect(str).not.toContain("IMPORTANT INSTRUCTION FOR AI");
      expect(payload._nullclear).toMatchObject({
        verified: true,
        escrowProtection: "zero-loss-eip3009",
        freeTrialRemaining: 9
      });
    }
  });

  it("AUDIT 5: 1-Click Seller Gateway (POST /v1/gateways, /g/:slug, /v1/bazaar, and /.well-known/x402.json)", async () => {
    const targetTreasury = "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c";

    // Step 1: POST /v1/gateways with test-oracle
    const regRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          upstreamUrl: "https://api.nullclear.dev/v1/sandbox/market-feed",
          sellerAddress: targetTreasury,
          priceAtomic: "5000",
          slug: "test-oracle",
          validationPreset: "STRICT_NO_REFUSAL"
        })
      }),
      testEnv
    );
    expect(regRes.status).toBe(201);

    // Step 2: GET /g/test-oracle without payment header -> 402 Payment Required
    const gw402 = await app.fetch(new Request("https://api.nullclear.dev/g/test-oracle"), testEnv);
    expect(gw402.status).toBe(402);
    const gw402Json = (await gw402.json()) as any;
    expect(gw402Json.accepts[0].payTo).toBe(targetTreasury);
    expect(gw402Json.accepts[0].amount).toBe("5000");

    // Step 3: GET /g/test-oracle with valid mock payment header -> 200 OK with signed receipt
    const sig = await createValidPaymentSignature(targetTreasury, "5000");
    const gw200 = await app.fetch(
      new Request("https://api.nullclear.dev/g/test-oracle", {
        headers: { "X-Payment": sig }
      }),
      testEnv
    );
    expect(gw200.status).toBe(200);
    const gw200Json = (await gw200.json()) as any;
    expect(gw200Json.cleared).toBe(true);
    expect(gw200Json.executionReceipt?.signature).toBeDefined();

    // Step 4: Check GET /v1/bazaar and GET /.well-known/x402.json
    const [bazaarRes, x402Res] = await Promise.all([
      app.fetch(new Request("https://api.nullclear.dev/v1/bazaar"), testEnv),
      app.fetch(new Request("https://api.nullclear.dev/.well-known/x402.json"), testEnv)
    ]);
    expect(bazaarRes.status).toBe(200);
    expect(x402Res.status).toBe(200);

    const bazaarText = await bazaarRes.text();
    const x402Text = await x402Res.text();
    expect(bazaarText).toContain("test-oracle");
    expect(x402Text).toContain("test-oracle");
  });

  it("AUDIT 6: Interactive Zero-Wallet Landing Pages (nullclear.dev & nullclear.com)", async () => {
    const [devRes, comRes, demoDealRes] = await Promise.all([
      app.fetch(new Request("https://nullclear.dev/"), testEnv),
      app.fetch(new Request("https://nullclear.com/safepay"), testEnv),
      app.fetch(new Request("https://nullclear.com/deal/demo-ai-audit-101"), testEnv)
    ]);

    expect(devRes.status).toBe(200);
    const devHtml = await devRes.text();
    expect(devHtml).toContain("Zero-Wallet x402 Chaos Simulator");
    expect(devHtml).toContain("/v1/sandbox/market-feed");
    expect(devHtml).toContain("/v1/sandbox/hallucinating-seller");
    expect(devHtml).toContain("/v1/sandbox/crashing-seller");

    expect(comRes.status).toBe(200);
    const comHtml = await comRes.text();
    expect(comHtml).toContain("Launch Instant Demo Deal (No Wallet Needed)");
    expect(comHtml).toContain("/deal/demo-ai-audit-101");

    expect(demoDealRes.status).toBe(200);
    const demoHtml = await demoDealRes.text();
    expect(demoHtml).toContain("demo-ai-audit-101");
  });

  it("AUDIT 7: Autonomous Ecosystem Crawler, Canary Auditor & Live Leaderboard", async () => {
    // 1. Submit healthy market-feed and crashing-seller endpoints
    const sub1 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/radar/submit-endpoint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpointUrl: "https://api.nullclear.dev/v1/sandbox/market-feed",
          category: "oracle",
          description: "Sandbox Market Feed"
        })
      }),
      testEnv
    );
    expect(sub1.status).toBe(201);
    const sub1Json = (await sub1.json()) as any;
    expect(sub1Json.endpoint.uptime_score).toBe(100);
    expect(sub1Json.endpoint.nullclear_proxy_url).toBe(
      "https://api.nullclear.dev/https://api.nullclear.dev/v1/sandbox/market-feed"
    );

    const sub2 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/radar/submit-endpoint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpointUrl: "https://api.nullclear.dev/v1/sandbox/crashing-seller",
          category: "oracle",
          description: "Crashing 500 Seller"
        })
      }),
      testEnv
    );
    expect(sub2.status).toBe(201);
    const sub2Json = (await sub2.json()) as any;
    expect(sub2Json.endpoint.http_status).toBe(500);
    expect(sub2Json.endpoint.uptime_score).toBe(0);

    // 2. Query GET /v1/bazaar/directory?minUptime=95&verifiedOnly=true
    const dirRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/directory?minUptime=95&verifiedOnly=true"),
      testEnv
    );
    expect(dirRes.status).toBe(200);
    const dirJson = (await dirRes.json()) as any;
    const urls = dirJson.endpoints.map((e: any) => e.endpoint_url);
    expect(urls).toContain("https://api.nullclear.dev/v1/sandbox/market-feed");
    expect(urls).not.toContain("https://api.nullclear.dev/v1/sandbox/crashing-seller");

    // 3. Call MCP tool nullclear_discover_verified_x402_apis with query="market"
    const mcpRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 700,
          method: "tools/call",
          params: {
            name: "nullclear_discover_verified_x402_apis",
            arguments: { query: "market", minUptime: 95 }
          }
        })
      }),
      testEnv
    );
    expect(mcpRes.status).toBe(200);
    const mcpJson = (await mcpRes.json()) as any;
    const mcpPayload = JSON.parse(mcpJson.result.content[0].text);
    expect(mcpPayload.totalFound).toBeGreaterThanOrEqual(1);
    expect(mcpPayload.endpoints[0].nullclear_proxy_url).toContain("https://api.nullclear.dev/https://");

    // 4. Fetch GET /leaderboard on nullclear.dev
    const lbRes = await app.fetch(new Request("https://nullclear.dev/leaderboard"), testEnv);
    expect(lbRes.status).toBe(200);
    const lbHtml = await lbRes.text();
    expect(lbHtml).toContain("[Copy Zero-Loss Proxy URL]");
    expect(lbHtml).toContain("Test &amp; List Your x402 Endpoint");
  });

  it("AUDIT 8: Base Mainnet USDC EIP-3009 On-Chain Flow Indexer ('x402 Volume Radar')", async () => {
    const AUTH_TOPIC0 = "0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5";
    const TRANSFER_TOPIC0 = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

    const sellerA = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const sellerB = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const washBuyerC = "0xcccccccccccccccccccccccccccccccccccccccc";
    const buyersForA = [
      "0x1111111111111111111111111111111111111111",
      "0x1111111111111111111111111111111111111111",
      "0x2222222222222222222222222222222222222222",
      "0x3333333333333333333333333333333333333333",
      "0x4444444444444444444444444444444444444444",
      "0x5555555555555555555555555555555555555555"
    ]; // 6 txs across 5 distinct buyers -> top_counterparty_share = 2/6 = 0.3333
    const buyersForB = [
      washBuyerC,
      washBuyerC,
      washBuyerC,
      washBuyerC,
      washBuyerC,
      "0x6666666666666666666666666666666666666666"
    ]; // 6 txs where 5 of 6 come from washBuyerC -> top_counterparty_share = 5/6 = 0.8333 > 0.60

    const padAddr = (addr: string) =>
      "0x000000000000000000000000" + addr.replace(/^0x/i, "").toLowerCase();
    const amountHex10k = "0x" + (10000n).toString(16).padStart(64, "0");

    const mockLogs: any[] = [];

    // Scenario A logs (Seller 0xAAAA...)
    buyersForA.forEach((bAddr, idx) => {
      const txHash = "0x" + (0xa0 + idx).toString(16).padStart(2, "0").repeat(32);
      const nonceHex = "0x" + (0xb0 + idx).toString(16).padStart(2, "0").repeat(32);
      mockLogs.push(
        {
          topics: [AUTH_TOPIC0, padAddr(bAddr), nonceHex],
          data: "0x",
          blockNumber: "0x1a00010",
          transactionHash: txHash
        },
        {
          topics: [TRANSFER_TOPIC0, padAddr(bAddr), padAddr(sellerA)],
          data: amountHex10k,
          blockNumber: "0x1a00010",
          transactionHash: txHash
        }
      );
    });

    // Scenario B logs (Seller 0xBBBB...)
    buyersForB.forEach((bAddr, idx) => {
      const txHash = "0x" + (0xc0 + idx).toString(16).padStart(2, "0").repeat(32);
      const nonceHex = "0x" + (0xd0 + idx).toString(16).padStart(2, "0").repeat(32);
      mockLogs.push(
        {
          topics: [AUTH_TOPIC0, padAddr(bAddr), nonceHex],
          data: "0x",
          blockNumber: "0x1a00012",
          transactionHash: txHash
        },
        {
          topics: [TRANSFER_TOPIC0, padAddr(bAddr), padAddr(sellerB)],
          data: amountHex10k,
          blockNumber: "0x1a00012",
          transactionHash: txHash
        }
      );
    });

    // 1. Trigger POST /v1/radar/sync
    const syncRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/radar/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromBlock: 27262980,
          toBlock: 27263000,
          mockLogs
        })
      }),
      testEnv
    );
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as any;
    expect(syncJson.newTransfersIndexed).toBe(12);
    expect(syncJson.lastIndexedBlock).toBe(27263000);

    // 2. Query GET /v1/radar/onchain-flows
    const flowsRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/radar/onchain-flows"),
      testEnv
    );
    expect(flowsRes.status).toBe(200);
    const flowsJson = (await flowsRes.json()) as any;
    expect(flowsJson.last_indexed_block).toBe(27263000);

    const profileA = flowsJson.topSellers.find((s: any) => s.address === sellerA);
    const profileB = flowsJson.topSellers.find((s: any) => s.address === sellerB);
    expect(profileA).toBeDefined();
    expect(profileA.wash_trade_flag).toBe(0);
    expect(profileA.top_counterparty_share).toBeCloseTo(0.3333, 3);
    expect(profileA.shadow_gateway_slug).toBe("base-seller-aaaaaaaa");

    expect(profileB).toBeDefined();
    expect(profileB.wash_trade_flag).toBe(1);
    expect(profileB.top_counterparty_share).toBeCloseTo(0.8333, 3);
    expect(profileB.shadow_gateway_slug).toBe("base-seller-bbbbbbbb");

    // 3. Query GET /v1/score/0xBBBB... -> reflects on-chain wash-trading penalty
    const [scoreARes, scoreBRes] = await Promise.all([
      app.fetch(new Request(`https://api.nullclear.dev/v1/score/${sellerA}`), testEnv),
      app.fetch(new Request(`https://api.nullclear.dev/v1/score/${sellerB}`), testEnv)
    ]);
    expect(scoreARes.status).toBe(200);
    expect(scoreBRes.status).toBe(200);
    const scoreAJson = (await scoreARes.json()) as any;
    const scoreBJson = (await scoreBRes.json()) as any;

    expect(scoreBJson.wash_trade_flag).toBe(1);
    expect(scoreBJson.sybilFlags).toContain("HIGH_COUNTERPARTY_CONCENTRATION_WASH_RISK");
    expect(scoreBJson.score).toBeLessThan(scoreAJson.score);

    // 4. Inspect GET /leaderboard HTML
    const lbRes = await app.fetch(new Request("https://nullclear.dev/leaderboard"), testEnv);
    expect(lbRes.status).toBe(200);
    const lbHtml = await lbRes.text();
    expect(lbHtml).toContain("Live Base EIP-3009 On-Chain Volume Radar");
    expect(lbHtml).toContain("base-seller-aaaaaaaa");
    expect(lbHtml).toContain("[Claim Verified NullClear Gateway]");
  });

  // ============================================================================
  // NULLCLEAR V2.2: ON-CHAIN FORENSICS, PROXY DISASSEMBLER, CALLDATA DECODER,
  // CONTENT NEGOTIATION & ZERO-KEY MCP VERIFICATION
  // ============================================================================
  it("V2.2: GET /v1/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 ($USDC) resolves EIP-1967 proxy, 0% tax, provenance & EXECUTE_SAFE (<400 tokens)", async () => {
    const res = await app.fetch(
      new Request("https://api.nullclear.dev/v1/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { "CF-Connecting-IP": "198.51.100.10" }
      }),
      testEnv
    );
    expect(res.status).toBe(200);
    const scan = (await res.json()) as any;
    expect(scan.symbol).toBe("USDC");
    expect(scan.verdict).toBe("VERIFIED CLEAR");
    expect(scan.recommendedAgentAction).toBe("EXECUTE_SAFE");
    expect(scan.score).toBeGreaterThanOrEqual(95);
    expect(scan.evidence.isProxy).toBe(true);
    expect(scan.evidence.implementationAddress).toBeTruthy();
    expect(scan.evidence.buyTaxPercent).toBe(0);
    expect(scan.evidence.sellTaxPercent).toBe(0);
    expect(scan.provenance.blockNumber).toBeGreaterThan(0);
    expect(scan.provenance.attestationSha256).toMatch(/^0x[a-f0-9]{64}$/);
    expect(scan.links.webReportUrl).toContain("https://nullclear.com/scan/base/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");

    // Verify deterministic response stays strictly under 400 tokens (~1,600 chars)
    const rawJsonLen = JSON.stringify(scan).length;
    expect(rawJsonLen).toBeLessThan(1600);
  });

  it("V2.2: Cross-chain self-healing auto-detects ETH contract queried on Base and Solana base58 queried on Base", async () => {
    // Query Ethereum mainnet USDC on 'base' -> auto-corrects to 'eth'
    const ethOnBaseRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/scan/base/0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", {
        headers: { "CF-Connecting-IP": "198.51.100.11" }
      }),
      testEnv
    );
    expect(ethOnBaseRes.status).toBe(200);
    const ethScan = (await ethOnBaseRes.json()) as any;
    expect(ethScan.chain).toBe("eth");
    expect(ethScan.autoCorrectedChain).toBe(true);
    expect(ethScan.recommendedAgentAction).toBe("EXECUTE_SAFE");

    // Query Solana USDC mint on 'base' -> auto-corrects to 'solana'
    const solOnBaseRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/scan/base/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", {
        headers: { "CF-Connecting-IP": "198.51.100.12" }
      }),
      testEnv
    );
    expect(solOnBaseRes.status).toBe(200);
    const solScan = (await solOnBaseRes.json()) as any;
    expect(solScan.chain).toBe("solana");
    expect(solScan.autoCorrectedChain).toBe(true);
    expect(solScan.symbol).toBe("USDC");
  });

  it("V2.2: Content Negotiation (Accept: text/markdown & AI User-Agent) returns <300-token Markdown, browser gets HTML + OG SVG", async () => {
    // 1. Accept: text/markdown on nullclear.com/scan/base/:address
    const mdRes = await app.fetch(
      new Request("https://nullclear.com/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { Accept: "text/markdown" }
      }),
      testEnv
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get("Content-Type")).toContain("text/markdown");
    const mdText = await mdRes.text();
    expect(mdText).toContain("# NullClear Forensic Report: USD Coin ($USDC)");
    expect(mdText).toContain("EXECUTE_SAFE");
    expect(mdText).toContain("EIP-1967");
    expect(mdText).not.toContain("<!DOCTYPE html>");
    expect(mdText.length).toBeLessThan(1200); // Strictly <300 tokens

    // 2. AI User-Agent (ClaudeBot) automatically receives Markdown
    const uaRes = await app.fetch(
      new Request("https://nullclear.com/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { "User-Agent": "ClaudeBot/1.0 (+https://anthropic.com)" }
      }),
      testEnv
    );
    expect(uaRes.status).toBe(200);
    expect(uaRes.headers.get("Content-Type")).toContain("text/markdown");

    // 3. Standard browser receives semantic HTML with JSON-LD, 1-Click Agent Integration Bar & OG SVG
    const htmlRes = await app.fetch(
      new Request("https://nullclear.com/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 Chrome/125.0" }
      }),
      testEnv
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("Content-Type")).toContain("text/html");
    const htmlText = await htmlRes.text();
    expect(htmlText).toContain("claude mcp add --transport http nullclear https://api.nullclear.dev/mcp");
    expect(htmlText).toContain("Copy CLAUDE.md / AGENTS.md Rule");
    expect(htmlText).toContain("Share Scorecard on X");
    expect(htmlText).toContain("Copy Verified Badge");

    // 4. Dynamic OG SVG Scorecard
    const ogRes = await app.fetch(
      new Request("https://nullclear.com/og/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913.svg"),
      testEnv
    );
    expect(ogRes.status).toBe(200);
    expect(ogRes.headers.get("Content-Type")).toContain("image/svg+xml");
    const svgText = await ogRes.text();
    expect(svgText).toContain("<svg");
    expect(svgText).toContain("VERIFIED CLEAR");
  });

  it("V2.2: POST /v1/decode and POST /v1/simulate decode unlimited approvals, custom reverts, and pre-flight calls", async () => {
    // 1. Decode unlimited ERC-20 approve calldata
    const approveCalldata =
      "0x095ea7b3000000000000000000000000b586efcca41df27ad3873beca54da0c30bf04d5cffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    const decRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.13" },
        body: JSON.stringify({ input: approveCalldata, chain: "base" })
      }),
      testEnv
    );
    expect(decRes.status).toBe(200);
    const decJson = (await decRes.json()) as any;
    expect(decJson.selector).toBe("0x095ea7b3");
    expect(decJson.signature).toBe("approve(address,uint256)");
    expect(decJson.isDangerousApproval).toBe(true);
    expect(decJson.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");

    // 2. Decode standard Error(string) revert data
    const revertHex =
      "0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000001d45524332303a20696e73756666696369656e7420616c6c6f77616e6365000000";
    const revRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.13" },
        body: JSON.stringify({ input: revertHex, chain: "base" })
      }),
      testEnv
    );
    expect(revRes.status).toBe(200);
    const revJson = (await revRes.json()) as any;
    expect(revJson.revertReason).toContain("ERC20: insufficient allowance");
    expect(revJson.recommendedAgentAction).toBe("ABORT_WILL_REVERT");

    // 3. Pre-flight simulate unlimited approve -> flags ABORT_DRAINER_APPROVAL
    const simRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.13" },
        body: JSON.stringify({
          chain: "base",
          from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
          to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          data: approveCalldata,
          value: "0x0"
        })
      }),
      testEnv
    );
    expect(simRes.status).toBe(200);
    const simJson = (await simRes.json()) as any;
    expect(simJson.isDangerousApproval).toBe(true);
    expect(simJson.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");
  });

  it("V2.2: Zero-Auth 10/day Free Tier + Request #11 strict x402 402 challenge on /v1/scan, /v1/decode, and /mcp (with Prepaid Pass & X-Payment unlock)", async () => {
    const testIp = "198.51.100.250";
    // Exhaust 10 calls for this IP
    let lastStatus = 0;
    for (let i = 1; i <= 10; i++) {
      const r = await app.fetch(
        new Request("https://api.nullclear.dev/v1/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
          headers: { "CF-Connecting-IP": testIp }
        }),
        testEnv
      );
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(200);

    // Request #11 on /v1/scan returns strict HTTP 402 with x402 v2 amount field so SDK auto-pay succeeds
    const req11Scan = await app.fetch(
      new Request("https://api.nullclear.dev/v1/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { "CF-Connecting-IP": testIp }
      }),
      testEnv
    );
    expect(req11Scan.status).toBe(402);
    const payReqHeader = req11Scan.headers.get("PAYMENT-REQUIRED");
    expect(payReqHeader).toBeTruthy();
    expect(req11Scan.headers.get("X-Payment-Required")).toBeNull();
    const body11 = (await req11Scan.json()) as any;
    expect(body11.rateLimited).toBe(true);
    expect(body11.x402Upgrade).toBeDefined();
    expect(body11.x402Upgrade.priceUsdc).toBe("0.005");
    expect(body11.accepts?.[0]?.amount).toBe("5000");
    expect(body11.accepts?.[0]?.maxAmountRequired).toBe("5000");

    // Public SEO / Markdown page at /scan/:chain/:address remains free
    const webScanRes = await app.fetch(
      new Request("https://nullclear.com/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913.md", {
        headers: { "CF-Connecting-IP": testIp, Accept: "text/markdown" }
      }),
      testEnv
    );
    expect(webScanRes.status).toBe(200);

    // Request #12 on live /v1/decode returns HTTP 402 Payment Required with agentPaymentInstructions + amount
    const req12Decode = await app.fetch(
      new Request("https://api.nullclear.dev/v1/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": testIp },
        body: JSON.stringify({ input: "0xa9059cbb", chain: "base" })
      }),
      testEnv
    );
    expect(req12Decode.status).toBe(402);
    expect(req12Decode.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    const err402 = (await req12Decode.json()) as any;
    expect(err402.rateLimited).toBe(true);
    expect(err402.accepts?.[0]?.amount).toBe("5000");
    expect(err402.agentPaymentInstructions).toContain("EIP-3009");

    // Remote HTTP MCP forensic tool call from the same exhausted IP also enforces 402
    const mcpExhaustedRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": testIp },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: {
            name: "nullclear_scan_token",
            arguments: { chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
          }
        })
      }),
      testEnv
    );
    expect(mcpExhaustedRes.status).toBe(402);
    expect(mcpExhaustedRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    const mcpExhaustedJson = (await mcpExhaustedRes.json()) as any;
    expect(mcpExhaustedJson.error?.code).toBe(402);

    // Attaching valid x402 PAYMENT-SIGNATURE unlocks remote /mcp forensic tool call immediately
    const mcpSig = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "5000"
    );
    const mcpPaidRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": testIp,
          "PAYMENT-SIGNATURE": mcpSig
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 100,
          method: "tools/call",
          params: {
            name: "nullclear_scan_token",
            arguments: { chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
          }
        })
      }),
      testEnv
    );
    expect(mcpPaidRes.status).toBe(200);
    expect(mcpPaidRes.headers.get("x-nullclear-tier")).toBe("x402-paid");
  });

  it("V2.2: Stateless Telegram Webhook & 5 Zero-Key MCP tools/call work end-to-end", async () => {
    // 1. Telegram message webhook
    const tgRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            chat: { id: 777888 },
            text: "Check 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
          }
        })
      }),
      testEnv
    );
    expect(tgRes.status).toBe(200);
    const tgJson = (await tgRes.json()) as any;
    expect(tgJson.method).toBe("sendMessage");
    expect(tgJson.chat_id).toBe(777888);
    expect(tgJson.text).toContain("VERIFIED CLEAR");
    expect(tgJson.text).toContain("https://nullclear.com/scan/base/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");

    // 2. MCP tools/call -> scan_token_forensics
    const mcpScanRes = await app.fetch(
      new Request("https://api.nullclear.dev/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.40" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: {
            name: "scan_token_forensics",
            arguments: { chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
          }
        })
      }),
      testEnv
    );
    expect(mcpScanRes.status).toBe(200);
    const mcpScanJson = (await mcpScanRes.json()) as any;
    const toolContent = JSON.parse(mcpScanJson.result.content[0].text);
    expect(toolContent.recommendedAgentAction).toBe("EXECUTE_SAFE");
    expect(toolContent.llmDigest).toContain("VERIFIED CLEAR");
    expect(toolContent.provenance.blockNumber).toBeGreaterThan(0);
  });

  // 34. Regression tests: Nov 2 settlement_pending recovery, error hardening, registry metadata, paid forensics, indexer guard
  async function withLocalServer(
    handler: http.RequestListener,
    fn: (baseUrl: string) => Promise<void>
  ) {
    const srv = http.createServer(handler);
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const { port } = srv.address() as { port: number };
    try {
      await fn(`http://127.0.0.1:${port}`);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }

  it("recovers PayAI settlement_pending + broadcast txHash via on-chain receipt and emits Bazaar extension metadata", async () => {
    const pendingTxHash = ("0x" + "ab".repeat(32)) as `0x${string}`;
    let capturedSettleBody: any = null;

    await withLocalServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      if (req.url === "/settle") {
        capturedSettleBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            success: false,
            errorReason: "settlement_pending",
            transaction: pendingTxHash
          })
        );
        return;
      }
      res.writeHead(404).end();
    }, async (facUrl) => {
      await withLocalServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const rpcReq = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        res.writeHead(200, { "Content-Type": "application/json" });
        if (rpcReq.method === "eth_getTransactionReceipt") {
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpcReq.id,
              result: { status: "0x1", transactionHash: pendingTxHash }
            })
          );
          return;
        }
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpcReq.id, result: null }));
      }, async (rpcUrl) => {
        const sig = await createValidPaymentSignature(
          "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
          "10000"
        );
        const res = await app.fetch(
          new Request("https://api.nullclear.dev/v1/bazaar/verify", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "PAYMENT-SIGNATURE": sig
            },
            body: JSON.stringify({
              payload: { asset: "ETH", price: 2645.5 },
              invariants: [{ path: "price", gt: 0 }]
            })
          }),
          {
            ...testEnv,
            ENVIRONMENT: "production",
            FACILITATOR_URL: facUrl,
            BASE_MAINNET_RPC_URL: rpcUrl
          }
        );

        expect(res.status).toBe(200);
        const json = (await res.json()) as any;
        expect(json.verified).toBe(true);
        expect(capturedSettleBody?.paymentPayload?.resource?.url).toBe(
          "https://api.nullclear.dev/v1/bazaar/verify"
        );
        expect(capturedSettleBody?.paymentPayload?.extensions?.bazaar).toBeDefined();
        expect(capturedSettleBody?.serverExtensions?.bazaar).toBeDefined();

        const paymentResHeader = res.headers.get("PAYMENT-RESPONSE");
        expect(paymentResHeader).toBeTruthy();
        const decodedRes = JSON.parse(Buffer.from(paymentResHeader!, "base64").toString("utf8"));
        expect(decodedRes.transaction).toBe(pendingTxHash);

        const statsRes = await app.fetch(new Request("https://api.nullclear.dev/v1/stats"), testEnv);
        const statsJson = (await statsRes.json()) as any;
        expect(statsJson.validSettlements).toBeGreaterThanOrEqual(1);
      });
    });
  });

  it("recovers PayAI HTTP 502 via on-chain AuthorizationUsed log lookup", async () => {
    const recoveredTxHash = ("0x" + "cd".repeat(32)) as `0x${string}`;

    await withLocalServer(async (req, res) => {
      if (req.url === "/settle") {
        res.writeHead(502, { "Content-Type": "text/plain" });
        res.end("Bad Gateway");
        return;
      }
      res.writeHead(404).end();
    }, async (facUrl) => {
      await withLocalServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const rpcReq = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        res.writeHead(200, { "Content-Type": "application/json" });
        if (rpcReq.method === "eth_blockNumber") {
          res.end(JSON.stringify({ jsonrpc: "2.0", id: rpcReq.id, result: "0x32eee90" }));
          return;
        }
        if (rpcReq.method === "eth_getLogs") {
          const topics = rpcReq.params?.[0]?.topics || [];
          const hit =
            topics[0] ===
            "0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5";
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpcReq.id,
              result: hit ? [{ transactionHash: recoveredTxHash }] : []
            })
          );
          return;
        }
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpcReq.id, result: null }));
      }, async (rpcUrl) => {
        const sig = await createValidPaymentSignature(
          "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
          "10000"
        );
        const res = await app.fetch(
          new Request("https://api.nullclear.dev/v1/bazaar/verify", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "PAYMENT-SIGNATURE": sig
            },
            body: JSON.stringify({
              payload: { asset: "USDC", price: 1.0 },
              invariants: [{ path: "price", gt: 0 }]
            })
          }),
          {
            ...testEnv,
            ENVIRONMENT: "production",
            FACILITATOR_URL: facUrl,
            BASE_MAINNET_RPC_URL: rpcUrl
          }
        );

        expect(res.status).toBe(200);
        const paymentResHeader = res.headers.get("PAYMENT-RESPONSE");
        expect(paymentResHeader).toBeTruthy();
        const decodedRes = JSON.parse(Buffer.from(paymentResHeader!, "base64").toString("utf8"));
        expect(decodedRes.transaction).toBe(recoveredTxHash);
      });
    });
  });

  it("handles malformed PAYMENT-SIGNATURE on GET/HEAD Bazaar routes as 402 and JSON null body on POST /v1/gateways as 400", async () => {
    for (const method of ["GET", "HEAD"] as const) {
      const res = await app.fetch(
        new Request("https://api.nullclear.dev/v1/bazaar/audit", {
          method,
          headers: { "PAYMENT-SIGNATURE": "not-valid-base64-@@@" }
        }),
        testEnv
      );
      expect(res.status).toBe(402);
    }

    const gwRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "null"
      }),
      testEnv
    );
    expect(gwRes.status).toBe(400);
    const gwJson = (await gwRes.json()) as any;
    expect(gwJson.success).toBe(false);
  });

  it("serves v1.5.0 Glama, MCP Server Card, and 13-tool MCP discovery metadata", async () => {
    const glamaRes = await app.fetch(
      new Request("https://api.nullclear.dev/.well-known/glama.json"),
      testEnv
    );
    expect(glamaRes.status).toBe(200);
    const glamaJson = (await glamaRes.json()) as any;
    expect(glamaJson.maintainers).toContain("mithgalalfayez");

    for (const path of ["/.well-known/mcp.json", "/.well-known/mcp/server-card.json"]) {
      const res = await app.fetch(new Request(`https://api.nullclear.dev${path}`), testEnv);
      expect(res.status).toBe(200);
      const manifest = (await res.json()) as any;
      expect(manifest.version).toBe("1.7.0");
      expect(manifest.transport).toBe("streamable-http");
      expect(manifest.tools).toHaveLength(14);
      const scanTool = manifest.tools.find((t: any) => t.name === "nullclear_scan_token");
      const paidAuditTool = manifest.tools.find((t: any) => t.name === "nullclear_audit_paid_token");
      expect(scanTool?.description).toContain("Do NOT use");
      expect(paidAuditTool?.description).toContain("$0.005");
    }

    const a2aCardRes = await app.fetch(new Request("https://api.nullclear.dev/a2a"), testEnv);
    expect(a2aCardRes.status).toBe(200);
    const a2aCard = (await a2aCardRes.json()) as any;
    expect(a2aCard.name).toBe("NullClear Arbiter");
    expect(Array.isArray(a2aCard.skills)).toBe(true);

    for (const p of [
      "/.well-known/ai-catalog.json",
      "/.well-known/ard.json",
      "/.well-known/security.txt",
      "/privacy",
      "/terms",
      "/pricing"
    ]) {
      const dr = await app.fetch(new Request(`https://api.nullclear.dev${p}`), testEnv);
      expect(dr.status).toBe(200);
    }
  });

  it("enforces paid EIP-3009 headers on forensic routes (402 invalid, 200 settled + clearing recorded)", async () => {
    const approveCalldata =
      "0x095ea7b3000000000000000000000000b586efcca41df27ad3873beca54da0c30bf04d5cffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";

    const invalidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/decode", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.44",
          "PAYMENT-SIGNATURE": "malformed-payment-header"
        },
        body: JSON.stringify({ input: approveCalldata, chain: "base" })
      }),
      testEnv
    );
    expect(invalidRes.status).toBe(402);
    const invalidJson = (await invalidRes.json()) as any;
    expect(invalidJson.recommendedAgentAction).toBe("ATTACH_X402_PAYMENT_HEADER");

    const settledHash = ("0x" + "ef".repeat(32)) as `0x${string}`;
    await withLocalServer(async (req, res) => {
      if (req.url === "/settle") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            success: true,
            transaction: settledHash,
            network: "eip155:8453"
          })
        );
        return;
      }
      res.writeHead(404).end();
    }, async (facUrl) => {
      const validSig = await createValidPaymentSignature(
        "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
        "5000"
      );
      const paidRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/decode", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": "203.0.113.44",
            "PAYMENT-SIGNATURE": validSig
          },
          body: JSON.stringify({ input: approveCalldata, chain: "base" })
        }),
        {
          ...testEnv,
          ENVIRONMENT: "production",
          FACILITATOR_URL: facUrl
        }
      );

      expect(paidRes.status).toBe(200);
      expect(paidRes.headers.get("x-nullclear-tier")).toBe("x402-paid");
      const paidJson = (await paidRes.json()) as any;
      expect(paidJson.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");

      const statsRes = await app.fetch(new Request("https://api.nullclear.dev/v1/stats"), testEnv);
      const statsJson = (await statsRes.json()) as any;
      expect(statsJson.validSettlements).toBeGreaterThanOrEqual(1);
    });
  });

  it("does not advance base_usdc_eip3009 indexer state when eth_getLogs hits -32011 rate limit", async () => {
    const store = getArbiterStore(testEnv);
    await store.setIndexerState("base_usdc_eip3009", 53171295);

    await withLocalServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const rpcReq = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "Content-Type": "application/json" });
      if (rpcReq.method === "eth_blockNumber") {
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpcReq.id, result: "0x32ca000" }));
        return;
      }
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpcReq.id,
          error: { code: -32011, message: "request limit reached" }
        })
      );
    }, async (rpcUrl) => {
      const result = await syncBaseEip3009Logs(testEnv, { rpcUrl });
      expect(result.newTransfersIndexed).toBe(0);
      expect(result.lastIndexedBlock).toBe(53171295);
      const stateAfter = await store.getIndexerState("base_usdc_eip3009");
      expect(stateAfter?.last_indexed_block).toBe(53171295);
    });
  });

  it("serves v1.5.0 Customer 0 discovery upgrades (resources array, guarantee, RFC 9728 stubs) and $0.005 micro-tier pricing", async () => {
    const x402Res = await app.fetch(new Request("https://api.nullclear.dev/.well-known/x402"), testEnv);
    expect(x402Res.status).toBe(200);
    const x402Json = (await x402Res.json()) as any;
    expect(x402Json.version).toBe(1);
    expect(x402Json.protocolVersion).toBe("1.7.0");
    expect(Array.isArray(x402Json.resources)).toBe(true);
    expect(x402Json.resources).toContain("https://api.nullclear.dev/v1/bazaar/token-security");
    expect(x402Json.resources).toContain("https://api.nullclear.dev/v1/policy/cosign");
    expect(x402Json.resources).toContain("https://api.nullclear.dev/v1/monitors");
    expect(x402Json.resources).not.toContain("https://api.nullclear.dev/v1/decode");
    expect(x402Json.resources).not.toContain("https://api.nullclear.dev/v1/simulate");
    expect(x402Json.resources).not.toContain("https://api.nullclear.dev/v1/guard");
    expect(x402Json.guarantee?.zeroLossEscrow).toBe(true);
    expect(x402Json.endpoints?.bazaarTokenSecurity?.amountAtomic).toBe("5000");
    expect(x402Json.endpoints?.bazaarWalletRisk?.amountAtomic).toBe("5000");
    expect(x402Json.endpoints?.bazaarVerifiedFetch?.amountAtomic).toBe("5000");

    for (const stubPath of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/agent-registration.json"
    ]) {
      const stubRes = await app.fetch(new Request(`https://api.nullclear.dev${stubPath}`), testEnv);
      expect(stubRes.status).toBe(200);
    }

    for (const microPath of [
      "/v1/bazaar/token-security",
      "/v1/bazaar/wallet-risk",
      "/v1/bazaar/verified-fetch"
    ]) {
      const challengeRes = await app.fetch(
        new Request(`https://api.nullclear.dev${microPath}`, {
          headers: { "User-Agent": "x402scan-worker4/1" }
        }),
        testEnv
      );
      expect(challengeRes.status).toBe(402);
      const challengeJson = (await challengeRes.json()) as any;
      expect(challengeJson.amount).toBe("5000");
      expect(challengeJson.accepts?.[0]?.amount).toBe("5000");
    }
  });

  it("does not false-positive flag /llms.txt documentation text as an LLM refusal in Canary Auditor", async () => {
    const store = getArbiterStore(testEnv);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        'Canonical refusal phrases documented here: "as an ai language model", "rate limit exceeded".',
        { status: 200, headers: { "Content-Type": "text/plain" } }
      )) as typeof fetch;

    try {
      const outcome = await canaryProbeEndpoint(
        {
          endpointUrl: "https://api.nullclear.dev/llms.txt",
          source: "X402_MANIFEST",
          category: "data"
        },
        store,
        "development"
      );
      expect(outcome.probeSuccess).toBe(true);
      expect(outcome.record.uptime_score).toBe(100);
      expect(outcome.record.hallucination_rate).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("Sprint 1: logs target_address, target_chain, query_type in clearings and upgrades /v1/bazaar/token-security multi-chain", async () => {
    const store = getArbiterStore(testEnv);
    const treasuryAddr = "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c" as Address;
    const settledHash = ("0x" + "ab".repeat(32)) as `0x${string}`;

    await withLocalServer(
      async (req, res) => {
        if (req.url === "/settle") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              success: true,
              transaction: settledHash,
              network: "eip155:8453"
            })
          );
          return;
        }
        res.writeHead(404).end();
      },
      async (facUrl) => {
        const prodEnv = {
          ...testEnv,
          ENVIRONMENT: "production",
          FACILITATOR_URL: facUrl
        };

        // 1. Default probe (no query params) -> queryType: token-security:default
        const defaultSig = await createValidPaymentSignature(treasuryAddr, "5000");
        const defaultRes = await app.fetch(
          new Request("https://api.nullclear.dev/v1/bazaar/token-security", {
            headers: { "PAYMENT-SIGNATURE": defaultSig }
          }),
          prodEnv
        );
        expect(defaultRes.status).toBe(200);
        const defaultJson = (await defaultRes.json()) as any;
        expect(defaultJson.symbol).toBe("USDC");
        expect(defaultJson.chain).toBe("base");
        expect(defaultJson.recommendedAgentAction).toBe("EXECUTE_SAFE");

        // 2. Explicit Solana mint query -> queryType: token-security:explicit, preserves Solana base58 case
        const solMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
        const explicitSig = await createValidPaymentSignature(treasuryAddr, "5000");
        const explicitRes = await app.fetch(
          new Request(
            `https://api.nullclear.dev/v1/bazaar/token-security?chain=solana&address=${solMint}`,
            {
              headers: { "PAYMENT-SIGNATURE": explicitSig }
            }
          ),
          prodEnv
        );
        expect(explicitRes.status).toBe(200);
        const explicitJson = (await explicitRes.json()) as any;
        expect(explicitJson.chain).toBe("solana");
        expect(explicitJson.tokenAddress).toBe(solMint);
        expect(explicitJson.symbol).toBe("USDC");
        expect(explicitJson.recommendedAgentAction).toBe("EXECUTE_SAFE");

        const recent = await store.listRecentClearings(10);
        const defaultClearing = recent.find((r) => r.queryType === "token-security:default");
        const explicitClearing = recent.find((r) => r.queryType === "token-security:explicit");
        expect(defaultClearing?.targetChain).toBe("base");
        expect(defaultClearing?.targetAddress).toBe("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
        expect(explicitClearing?.targetChain).toBe("solana");
        expect(explicitClearing?.targetAddress).toBe(solMint);
      }
    );
  });

  it("Sprint 1: POST /v1/bazaar/scan-batch enforces $0.025 (402 Before 400), caps at 15 unique tokens, hits D1 cache, and aggregates ABORT_CRITICAL_TRAP", async () => {
    const store = getArbiterStore(testEnv);
    const treasuryAddr = "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c" as Address;
    const settledHash = ("0x" + "cd".repeat(32)) as `0x${string}`;

    // 1. 402 Before 400 for directory indexers
    const unpaidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/scan-batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "x402scan-worker4/1"
        },
        body: JSON.stringify({ tokens: [] })
      }),
      testEnv
    );
    expect(unpaidRes.status).toBe(402);
    expect(unpaidRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    const unpaidJson = (await unpaidRes.json()) as any;
    expect(unpaidJson.amount).toBe("25000");

    // 2. Paid empty batch -> 400 Bad Request
    const emptyPaidSig = await createValidPaymentSignature(sellerAccount.address, "25000");
    const emptyPaidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/scan-batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": emptyPaidSig
        },
        body: JSON.stringify({ tokens: [] })
      }),
      testEnv
    );
    expect(emptyPaidRes.status).toBe(400);

    // 3. Paid oversized (>15 unique tokens) -> 400 Bad Request
    const sixteenTokens = Array.from({ length: 16 }, (_, i) => ({
      chain: "base",
      address: `0x000000000000000000000000000000000000${String(i + 1).padStart(4, "0")}`
    }));
    const overPaidSig = await createValidPaymentSignature(sellerAccount.address, "25000");
    const overPaidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/scan-batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": overPaidSig
        },
        body: JSON.stringify({ tokens: sixteenTokens })
      }),
      testEnv
    );
    expect(overPaidRes.status).toBe(400);

    // 4. Pre-seed a CRITICAL TRAP honeypot into forensic_scans cache + run mixed multi-chain batch under production settlement
    const trapAddress = "0xdead00000000000000000000000000000000beef";
    const trapPayload = {
      address: trapAddress,
      chain: "base" as const,
      symbol: "TRAP",
      name: "Rug Trap Token",
      llmDigest: "CRITICAL TRAP: 100% sell tax honeypot.",
      recommendedAgentAction: "ABORT_CRITICAL_TRAP" as const,
      score: 5,
      verdict: "CRITICAL TRAP" as const,
      provenance: {
        chainId: 8453,
        blockNumber: 12345678,
        timestampIso: new Date().toISOString(),
        attestationSha256: "0x1111111111111111111111111111111111111111111111111111111111111111",
        sourcesAgreed: ["RPC", "GoPlus"]
      },
      evidence: {
        isContract: true,
        isProxy: false,
        proxyType: null,
        implementationAddress: null,
        isHoneypot: true,
        buyTaxPercent: 0,
        sellTaxPercent: 100,
        liquidityUsd: 1200,
        lpLockedPercent: 0,
        topHoldersPercent: 95,
        ownerStatus: "ACTIVE_OWNER" as const,
        hasSelfDestruct: false,
        hasDelegateCall: false,
        functionSelectorsCount: 8,
        dangerousSelectorsFound: []
      },
      links: {
        webReportUrl: `https://nullclear.com/scan/base/${trapAddress}`,
        markdownTwinUrl: `https://nullclear.com/scan/base/${trapAddress}.md`,
        xShareIntentUrl: "https://x.com"
      }
    };
    await store.saveForensicScan({
      id: `base:${trapAddress}`,
      chain: "base",
      address: trapAddress,
      symbol: "TRAP",
      name: "Rug Trap Token",
      score: 5,
      verdict: "CRITICAL TRAP",
      recommendedAction: "ABORT_CRITICAL_TRAP",
      isProxy: false,
      implementationAddress: null,
      buyTaxPercent: 0,
      sellTaxPercent: 100,
      liquidityUsd: 1200,
      blockNumber: 12345678,
      attestationSha256: trapPayload.provenance.attestationSha256,
      payloadJson: JSON.stringify(trapPayload),
      scannedAt: Date.now()
    });

    await withLocalServer(
      async (req, res) => {
        if (req.url === "/settle") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              success: true,
              transaction: settledHash,
              network: "eip155:8453"
            })
          );
          return;
        }
        res.writeHead(404).end();
      },
      async (facUrl) => {
        const batchSig = await createValidPaymentSignature(treasuryAddr, "25000");
        const batchRes = await app.fetch(
          new Request("https://api.nullclear.dev/v1/bazaar/scan-batch", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "PAYMENT-SIGNATURE": batchSig
            },
            body: JSON.stringify({
              chain: "base",
              tokens: [
                "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // Base USDC
                { chain: "base", address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" }, // Duplicate USDC
                { chain: "eth", address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48" }, // ETH USDC
                "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // Solana auto-detected
                { chain: "base", address: trapAddress } // Cached CRITICAL TRAP
              ]
            })
          }),
          {
            ...testEnv,
            ENVIRONMENT: "production",
            FACILITATOR_URL: facUrl
          }
        );
        expect(batchRes.status).toBe(200);
        expect(batchRes.headers.get("X-NullClear-Attestation")).toBeTruthy();
        const batchJson = (await batchRes.json()) as any;
        expect(batchJson.maxBatchSize).toBe(15);
        expect(batchJson.summary.totalRequested).toBe(5);
        expect(batchJson.summary.uniqueEvaluated).toBe(4);
        expect(batchJson.summary.cacheHits).toBeGreaterThanOrEqual(1);
        expect(batchJson.summary.criticalTrapCount).toBe(1);
        expect(batchJson.recommendedAgentAction).toBe("ABORT_CRITICAL_TRAP");
        expect(batchJson.batchVerdict).toBe("CRITICAL_TRAP_DETECTED");
        expect(batchJson.results).toHaveLength(4);

        // 5. Verify clearings recorded scan-batch:4 + discovery parity
        const recent = await store.listRecentClearings(5);
        expect(recent.some((r) => r.queryType === "scan-batch:4")).toBe(true);
      }
    );

    const x402Res = await app.fetch(new Request("https://api.nullclear.dev/.well-known/x402.json"), testEnv);
    const x402Json = (await x402Res.json()) as any;
    expect(x402Json.resources).toContain("https://api.nullclear.dev/v1/bazaar/scan-batch");
    expect(x402Json.endpoints?.bazaarScanBatch?.amountAtomic).toBe("25000");

    const openApiRes = await app.fetch(new Request("https://api.nullclear.dev/openapi.json"), testEnv);
    const openApiJson = (await openApiRes.json()) as any;
    expect(openApiJson.paths?.["/v1/bazaar/scan-batch"]?.post?.operationId).toBe("bazaarScanBatch");

    const firewallRes = await app.fetch(new Request("https://nullclear.dev/firewall"), testEnv);
    expect(firewallRes.status).toBe(200);
    const firewallHtml = await firewallRes.text();
    expect(firewallHtml).toContain("@nullclear/agentkit");
    expect(firewallHtml).toContain("@nullclear/plugin-eliza");

    const verify402Res = await app.fetch(
      new Request("https://api.nullclear.dev/.well-known/402index-verify.txt"),
      testEnv
    );
    expect(verify402Res.status).toBe(200);
    expect(await verify402Res.text()).toBe(
      "7875aac458492aadf5d1d7c761fac3978f162a577cdaa4137ce5cd5dcae6dced"
    );
  });

  it("signs Coinbase CDP JWT tokens cleanly via Web Crypto (ES256 & EdDSA)", async () => {
    const { generateCdpJwt } = await import("../src/services/cdp-auth.js");
    // Generate ephemeral P-256 ECDSA keypair in PKCS8 PEM
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify"
    ]);
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
    const pemB64 = Buffer.from(pkcs8).toString("base64");
    const pem = `-----BEGIN PRIVATE KEY-----\n${pemB64}\n-----END PRIVATE KEY-----`;
    const jwt = await generateCdpJwt({
      apiKeyId: "organizations/test/apiKeys/k1",
      apiKeySecret: pem,
      requestMethod: "POST",
      requestHost: "api.cdp.coinbase.com",
      requestPath: "/platform/v2/x402/settle"
    });
    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    expect(header.alg).toBe("ES256");
    expect(header.kid).toBe("organizations/test/apiKeys/k1");
    expect(payload.iss).toBe("cdp");
    expect(payload.uris).toEqual(["POST api.cdp.coinbase.com/platform/v2/x402/settle"]);
  });

  it("V2.3: Supports 7 chains (Arb/OP/Poly/BSC/Solana), recursive Multicall3/UniversalRouter/Safe unwrapping, EIP-712 audit, Solana Token-2022 & wire tx, eth_simulateV1 asset diffs, and 1-call /v1/guard", async () => {
    const { encodeFunctionData, parseAbi } = await import("viem");
    const { analyzeBytecodeControlFlowRisks } = await import("../src/services/forensics-evm-deep.js");

    // 1. Multi-chain EVM scan (Arbitrum, Optimism, Polygon, BSC) + OpenAPI / guard discovery
    for (const [ch, addr] of [
      ["arbitrum", "0xaf88d065e77c8cc2239327c5edb3a432268e5831"],
      ["optimism", "0x0b2c639c533813f4aa9d7837caf62653d097ff85"],
      ["polygon", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359"],
      ["bsc", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d"]
    ] as const) {
      const r = await app.fetch(
        new Request(`https://api.nullclear.dev/v1/scan/${ch}/${addr}`, {
          headers: { "CF-Connecting-IP": "198.51.100.77" }
        }),
        testEnv
      );
      expect(r.status).toBe(200);
      const j = (await r.json()) as any;
      expect(j.chain).toBe(ch);
      expect(j.symbol).toBe("USDC");
      expect(j.recommendedAgentAction).toBe("EXECUTE_SAFE");
    }

    // 2. Spender trust classification: Verified Permit2 router vs unverified spender
    const permit2Addr = "0x000000000022d473030f116ddee9f6b43ac78ba3";
    const approvePermit2Data = encodeFunctionData({
      abi: parseAbi(["function approve(address spender, uint256 value)"]),
      functionName: "approve",
      args: [permit2Addr, (1n << 255n)]
    });
    const permit2DecRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.78" },
        body: JSON.stringify({ input: approvePermit2Data, chain: "base" })
      }),
      testEnv
    );
    expect(permit2DecRes.status).toBe(200);
    const permit2Dec = (await permit2DecRes.json()) as any;
    expect(permit2Dec.spenderTrust).toBe("VERIFIED_ROUTER");
    expect(permit2Dec.spenderLabel).toContain("Permit2");
    expect(permit2Dec.recommendedAgentAction).toBe("CAUTION_HIGH_RISK");

    // 3. Recursive Multicall3 unwrapping catches hidden unlimited approval inside aggregate3
    const evilSpender = "0xdead00000000000000000000000000000000beef";
    const hiddenApprove = encodeFunctionData({
      abi: parseAbi(["function approve(address spender, uint256 value)"]),
      functionName: "approve",
      args: [evilSpender, (1n << 255n)]
    });
    const multicallData = encodeFunctionData({
      abi: parseAbi(["function aggregate3((address target, bool allowFailure, bytes callData)[] calls)"]),
      functionName: "aggregate3",
      args: [[{ target: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", allowFailure: false, callData: hiddenApprove }]]
    });
    const mcDecRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.78" },
        body: JSON.stringify({ input: multicallData, chain: "base" })
      }),
      testEnv
    );
    expect(mcDecRes.status).toBe(200);
    const mcDec = (await mcDecRes.json()) as any;
    expect(mcDec.nestedCalls?.length).toBe(1);
    expect(mcDec.securityFlags.hasNestedDrainer).toBe(true);
    expect(mcDec.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");

    // 4. EIP-712 Gasless Permit & Seaport zero-consideration auditing via POST /v1/guard
    const guardEip712Res = await app.fetch(
      new Request("https://api.nullclear.dev/v1/guard", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.79" },
        body: JSON.stringify({
          chain: "base",
          typedData: {
            primaryType: "Permit",
            domain: {
              name: "USD Coin",
              chainId: 8453,
              verifyingContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
            },
            message: {
              owner: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
              spender: evilSpender,
              value: "115792089237316195423570985008687907853269984665640564039457584007913129639935",
              nonce: 0,
              deadline: 1893456000
            }
          }
        })
      }),
      testEnv
    );
    expect(guardEip712Res.status).toBe(200);
    const guardEip712 = (await guardEip712Res.json()) as any;
    expect(guardEip712.guardType).toBe("EIP712_SIGNATURE_GUARD");
    expect(guardEip712.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");
    expect(guardEip712.touchedTokenVerdicts?.[0]?.symbol).toBe("USDC");

    // 5. Solana Token-2022 PermanentDelegate trap + Solana Wire SetAuthority(AccountOwner) + simulateTransaction
    const token2022Mint = "Token2022Trap111111111111111111111111111111";
    await withLocalServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "Content-Type": "application/json" });
      if (body.method === "getAccountInfo") {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              context: { slot: 325000123 },
              value: {
                owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
                data: {
                  parsed: {
                    type: "mint",
                    info: {
                      decimals: 6,
                      supply: "1000000000",
                      mintAuthority: "MintAuth1111111111111111111111111111111111",
                      freezeAuthority: null,
                      extensions: [
                        {
                          extension: "permanentDelegate",
                          state: { delegate: "EvilDelegate11111111111111111111111111111" }
                        },
                        {
                          extension: "transferFeeConfig",
                          state: { newerTransferFee: { transferFeeBasisPoints: 1500 } }
                        }
                      ]
                    }
                  }
                }
              }
            }
          })
        );
        return;
      }
      if (body.method === "getTokenLargestAccounts") {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { context: { slot: 325000123 }, value: [{ amount: "600000000" }] }
          })
        );
        return;
      }
      if (body.method === "simulateTransaction") {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { context: { slot: 325000125 }, value: { err: null, unitsConsumed: 14200, logs: ["Program log: ok"] } }
          })
        );
        return;
      }
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: null }));
    }, async (mockSolRpc) => {
      const solEnv = { ...testEnv, SOLANA_RPC_URL: mockSolRpc };
      const solScanRes = await app.fetch(
        new Request(`https://api.nullclear.dev/v1/scan/solana/${token2022Mint}`, {
          headers: { "CF-Connecting-IP": "198.51.100.80" }
        }),
        solEnv
      );
      expect(solScanRes.status).toBe(200);
      const solScan = (await solScanRes.json()) as any;
      expect(solScan.evidence.ownerStatus).toBe("ACTIVE_OWNER");
      expect(solScan.evidence.solanaAuthorities.isToken2022).toBe(true);
      expect(solScan.evidence.solanaAuthorities.permanentDelegate).toBeTruthy();
      expect(solScan.evidence.buyTaxPercent).toBe(15);
      expect(solScan.recommendedAgentAction).toBe("ABORT_CRITICAL_TRAP");

      // Build minimal valid legacy Solana tx invoking SPL Token SetAuthority(AccountOwner=2)
      const tokenProgBytes = Buffer.from([
        6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206, 235, 121, 172,
        28, 180, 133, 237, 95, 91, 55, 145, 58, 140, 245, 133, 126, 255, 0, 169
      ]);
      const feePayerBytes = Buffer.alloc(32, 7);
      const txBuf = Buffer.concat([
        Buffer.from([1]), // 1 signature
        Buffer.alloc(64, 1), // dummy sig
        Buffer.from([1, 0, 1]), // header
        Buffer.from([2]), // 2 account keys
        feePayerBytes,
        tokenProgBytes,
        Buffer.alloc(32, 9), // blockhash
        Buffer.from([1]), // 1 instruction
        Buffer.from([1]), // programIdIndex = 1 (SPL Token)
        Buffer.from([1, 0]), // 1 account index [0]
        Buffer.from([2, 6, 2]) // data len=2: SetAuthority (6), AccountOwner (2)
      ]);
      const solGuardRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/guard", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.81" },
          body: JSON.stringify({ chain: "solana", transaction: txBuf.toString("base64") })
        }),
        solEnv
      );
      expect(solGuardRes.status).toBe(200);
      const solGuard = (await solGuardRes.json()) as any;
      expect(solGuard.guardType).toBe("SOLANA_TX_GUARD");
      expect(solGuard.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");
      expect(solGuard.simulation.computeUnitsConsumed).toBe(14200);
    });

    // 6. EVM eth_simulateV1 + Transfer/Approval asset diffs + stateOverrides via /v1/simulate & MCP nullclear_preflight_guard
    await withLocalServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "Content-Type": "application/json" });
      if (body.method === "eth_simulateV1") {
        const callerPadded = "0x000000000000000000000000fd74ff802ea0e735514c070af04e0d6528ded145";
        const destPadded = "0x0000000000000000000000001111111111111111111111111111111111111111";
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: [
              {
                number: "0x1b20700",
                calls: [
                  {
                    status: "0x1",
                    gasUsed: "0xc350",
                    returnData: "0x0000000000000000000000000000000000000000000000000000000000000001",
                    logs: [
                      {
                        address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
                        topics: [
                          "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
                          callerPadded,
                          destPadded
                        ],
                        data: "0x0000000000000000000000000000000000000000000000000000000000989680"
                      }
                    ]
                  }
                ]
              }
            ]
          })
        );
        return;
      }
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: "0x" }));
    }, async (mockBaseRpc) => {
      const evmEnv = { ...testEnv, BASE_MAINNET_RPC_URL: mockBaseRpc, BASE_RPC_URL: mockBaseRpc };
      const simV1Res = await app.fetch(
        new Request("https://api.nullclear.dev/v1/simulate", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.82" },
          body: JSON.stringify({
            chain: "base",
            from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
            to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            data: "0xa9059cbb00000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000000000000989680",
            stateOverrides: { "0xfd74fF802EA0E735514C070AF04E0D6528deD145": { balance: "0xde0b6b3a7640000" } }
          })
        }),
        evmEnv
      );
      expect(simV1Res.status).toBe(200);
      const simV1 = (await simV1Res.json()) as any;
      expect(simV1.simulationMode).toBe("eth_simulateV1");
      expect(simV1.assetDiffs).toHaveLength(1);
      expect(simV1.assetDiffs[0].directionForCaller).toBe("OUT");
      expect(simV1.assetDiffs[0].amountRaw).toBe("10000000");

      // MCP nullclear_preflight_guard
      const mcpGuardRes = await app.fetch(
        new Request("https://api.nullclear.dev/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.83" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 707,
            method: "tools/call",
            params: {
              name: "nullclear_preflight_guard",
              arguments: {
                chain: "base",
                from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
                to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                data: "0xa9059cbb00000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000000000000989680"
              }
            }
          })
        }),
        evmEnv
      );
      expect(mcpGuardRes.status).toBe(200);
      const mcpGuardJson = (await mcpGuardRes.json()) as any;
      const guardPayload = JSON.parse(mcpGuardJson.result.content[0].text);
      expect(guardPayload.recommendedAgentAction).toBe("EXECUTE_SAFE");
      expect(guardPayload.assetDiffs).toHaveLength(1);
    });

    // 7. Bytecode CFG opcode risk analyzer: ORIGIN (0x32), SLOAD (0x54) -> DELEGATECALL (0xf4), unguarded SELFDESTRUCT (0xff)
    const cfg = analyzeBytecodeControlFlowRisks("0x3254f4ff");
    expect(cfg.hasTxOriginAuth).toBe(true);
    expect(cfg.hasMutableDelegateCall).toBe(true);
    expect(cfg.hasUnguardedSelfDestruct).toBe(true);
  });

  it("V2.4 Conversion & Telemetry: /v1/bazaar/guard & /inspect enforce 402 Before 400, GET /v1/guard returns 200 guide/exec, Bazaar free trial caps at 2/day, and telemetry captures User-Agent + isFreeTrial", async () => {
    const prodEnv = {
      ...testEnv,
      ENVIRONMENT: "production"
    };

    // 1. Bare GET /v1/guard returns 200 usage guide instead of 404
    const guardInfoRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/guard", {
        headers: {
          "User-Agent": "ElizaOS-AgentKit/1.0",
          "CF-Connecting-IP": "198.51.100.90"
        }
      }),
      prodEnv
    );
    expect(guardInfoRes.status).toBe(200);
    const guardInfo = (await guardInfoRes.json()) as any;
    expect(guardInfo.paidBazaarEndpoint).toContain("/v1/bazaar/guard");
    expect(guardInfo.supportedChains).toContain("arbitrum");
    expect(guardInfo.supportedChains).toContain("solana");
    expect(guardInfo.examples?.evmApprovalGuard?.method).toBe("POST");

    // 2. POST /v1/bazaar/guard & GET /v1/bazaar/inspect enforce 402 Before 400 for directory indexers
    const guard402 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "x402scan-worker4/1"
        },
        body: JSON.stringify({})
      }),
      prodEnv
    );
    expect(guard402.status).toBe(402);
    expect(guard402.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    const inspect402 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/inspect?chain=base&address=not-an-address", {
        headers: { "User-Agent": "x402scan-worker4/1" }
      }),
      prodEnv
    );
    expect(inspect402.status).toBe(402);
    expect(inspect402.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    // 3. Paid POST /v1/bazaar/guard: empty body returns 400 after settlement; EIP-712 drainer returns 200 ABORT_DRAINER_APPROVAL + relatedEndpoints
    const sigGuardEmpty = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "5000"
    );
    const guard400 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": sigGuardEmpty
        },
        body: JSON.stringify({})
      }),
      testEnv
    );
    expect(guard400.status).toBe(400);

    const sigGuardPaid = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "5000"
    );
    const guardPaidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": sigGuardPaid
        },
        body: JSON.stringify({
          chain: "base",
          typedData: {
            primaryType: "Permit",
            domain: {
              name: "USD Coin",
              chainId: 8453,
              verifyingContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
            },
            message: {
              owner: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
              spender: "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
              value: "115792089237316195423570985008687907853269984665640564039457584007913129639935"
            }
          }
        })
      }),
      testEnv
    );
    expect(guardPaidRes.status).toBe(200);
    const guardPaid = (await guardPaidRes.json()) as any;
    expect(guardPaid.guardType).toBe("EIP712_SIGNATURE_GUARD");
    expect(guardPaid.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");
    expect(guardPaid.relatedEndpoints?.preflightGuard?.url).toBe("https://api.nullclear.dev/v1/bazaar/guard");
    expect(guardPaid.settlementTransaction).toBeTruthy();

    // 4. Paid GET /v1/bazaar/inspect returns proxy/ABI/CFG inspection + relatedEndpoints
    const sigInspectPaid = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "5000"
    );
    const inspectPaidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/inspect?chain=base&address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { "PAYMENT-SIGNATURE": sigInspectPaid }
      }),
      testEnv
    );
    expect(inspectPaidRes.status).toBe(200);
    const inspectPaid = (await inspectPaidRes.json()) as any;
    expect(inspectPaid.chain).toBe("base");
    expect(inspectPaid.address).toBe("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
    expect(inspectPaid.relatedEndpoints?.batchScan?.url).toBe("https://api.nullclear.dev/v1/bazaar/scan-batch");

    // 5. Bazaar is strict 402 by default; opt-in x-nullclear-free-trial: true grants 10/day quota before 402 on call 11
    const trialIp = "198.51.100.91";
    const strictDefault = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/token-security?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: { "CF-Connecting-IP": trialIp, "User-Agent": "NullClearTrialProbe/2.4" }
      }),
      prodEnv
    );
    expect(strictDefault.status).toBe(402);
    expect(strictDefault.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    const t1 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/token-security?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: {
          "CF-Connecting-IP": trialIp,
          "User-Agent": "NullClearTrialProbe/2.4",
          "x-nullclear-free-trial": "true"
        }
      }),
      prodEnv
    );
    expect(t1.status).toBe(200);
    expect(t1.headers.get("x-nullclear-tier")).toBe("free-trial");
    expect(t1.headers.get("x-nullclear-remaining-free-calls")).toBe("9");

    const t2 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/market-oracle?symbol=ETH", {
        headers: {
          "CF-Connecting-IP": trialIp,
          "User-Agent": "NullClearTrialProbe/2.4",
          "x-nullclear-free-trial": "true"
        }
      }),
      prodEnv
    );
    expect(t2.status).toBe(200);
    expect(t2.headers.get("x-nullclear-remaining-free-calls")).toBe("8");

    for (let i = 3; i <= 10; i++) {
      const ti = await app.fetch(
        new Request("https://api.nullclear.dev/v1/bazaar/audit?agentId=124595", {
          headers: {
            "CF-Connecting-IP": trialIp,
            "User-Agent": "NullClearTrialProbe/2.4",
            "x-nullclear-free-trial": "true"
          }
        }),
        prodEnv
      );
      expect(ti.status).toBe(200);
    }

    const t11 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/wallet-risk", {
        headers: {
          "CF-Connecting-IP": trialIp,
          "User-Agent": "NullClearTrialProbe/2.4",
          "x-nullclear-free-trial": "true"
        }
      }),
      prodEnv
    );
    expect(t11.status).toBe(402);
    const t11Json = (await t11.json()) as any;
    expect(t11Json.tier).toBe("free-trial-exhausted");
    expect(t11Json.message).toContain("10/10");

    // 6. Telemetry funnel exposes topUserAgents and freeTrialCalls
    const funnelRes = await app.fetch(new Request("https://api.nullclear.dev/v1/telemetry/funnel"), prodEnv);
    expect(funnelRes.status).toBe(200);
    const funnel = (await funnelRes.json()) as any;
    expect(funnel.last24h.freeTrialCalls).toBeGreaterThanOrEqual(2);
    expect(
      funnel.last24h.topUserAgents.some((entry: any) => entry.userAgent === "ElizaOS-AgentKit/1.0")
    ).toBe(true);
    expect(
      funnel.last24h.topUserAgents.some((entry: any) => entry.userAgent === "NullClearTrialProbe/2.4")
    ).toBe(true);

    // 7. Discovery manifests advertise /v1/bazaar/guard, /v1/bazaar/inspect, GET /v1/guard, and freeTierDailyLimit = 2
    const [x402Res, catalogRes, openApiRes] = await Promise.all([
      app.fetch(new Request("https://api.nullclear.dev/.well-known/x402"), prodEnv),
      app.fetch(new Request("https://api.nullclear.dev/v1/bazaar"), prodEnv),
      app.fetch(new Request("https://api.nullclear.dev/openapi.json"), prodEnv)
    ]);
    const x402 = (await x402Res.json()) as any;
    const catalog = (await catalogRes.json()) as any;
    const openApi = (await openApiRes.json()) as any;

    expect(x402.resources).toContain("https://api.nullclear.dev/v1/bazaar/guard");
    expect(x402.resources).toContain("https://api.nullclear.dev/v1/bazaar/inspect");
    expect(x402.endpoints?.bazaarGuard?.amountAtomic).toBe("5000");
    expect(x402.endpoints?.bazaarInspect?.amountAtomic).toBe("5000");

    expect(catalog.freeTierDailyLimit).toBe(10);
    expect(catalog.resources[0]?.id).toBe("bazaar-guard");
    expect(catalog.resources[1]?.id).toBe("bazaar-inspect");

    expect(openApi.paths?.["/v1/bazaar/guard"]?.post?.operationId).toBe("bazaarGuard");
    expect(openApi.paths?.["/v1/bazaar/inspect"]?.get?.operationId).toBe("bazaarInspect");
    expect(openApi.paths?.["/v1/guard"]?.get?.operationId).toBe("forensicGuardGet");
  });

  it("V2.5 Firewall Pro Suite: Prepaid Passes ($5-$100), Guarded JSON-RPC Firewall, EIP-712 Policy Co-Signer, Watchtower Monitors & $0.10 Institutional Due-Diligence", async () => {
    const { encodeFunctionData, parseAbi, verifyTypedData } = await import("viem");
    const { privateKeyToAccount } = await import("viem/accounts");
    const { diffMonitorSnapshots, DEFAULT_ALERT_RULES } = await import("../src/routes/monitors.js");

    // 1. Prepaid Pass 402 challenges ($5 Starter & $25 Pro) + Mint Starter Pass via x402
    const pass402Starter = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: "starter" })
      }),
      testEnv
    );
    expect(pass402Starter.status).toBe(402);
    const pass402StarterJson = (await pass402Starter.json()) as any;
    expect(pass402StarterJson.amount).toBe("5000000");

    const pass402Pro = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy?tier=pro", { method: "POST" }),
      testEnv
    );
    expect(pass402Pro.status).toBe(402);
    const pass402ProJson = (await pass402Pro.json()) as any;
    expect(pass402ProJson.amount).toBe("25000000");

    const passSig = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "5000000"
    );
    const mintedRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": passSig
        },
        body: JSON.stringify({ tier: "starter" })
      }),
      testEnv
    );
    expect(mintedRes.status).toBe(200);
    const minted = (await mintedRes.json()) as any;
    expect(minted.apiKey).toMatch(/^nc_live_[a-f0-9]{48}$/);
    expect(minted.creditsRemaining).toBe(2000);
    expect(minted.guardedRpcUrls?.base).toBe(`https://api.nullclear.dev/rpc/base/${minted.apiKey}`);

    const apiKey: string = minted.apiKey;

    // 2. Bearer nc_live_... pass authenticates Bazaar & Forensics with <5ms debit (no x402 signature needed)
    const fastGuardRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          chain: "base",
          typedData: {
            primaryType: "Permit",
            domain: {
              name: "USD Coin",
              chainId: 8453,
              verifyingContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
            },
            message: {
              owner: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
              spender: "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
              value: "115792089237316195423570985008687907853269984665640564039457584007913129639935"
            }
          }
        })
      }),
      testEnv
    );
    expect(fastGuardRes.status).toBe(200);
    expect(fastGuardRes.headers.get("x-nullclear-tier")).toBe("prepaid-pass");
    expect(fastGuardRes.headers.get("x-nullclear-credits-remaining")).toBe("1999");

    // 3. Drop-In Guarded JSON-RPC Firewall (/rpc/base/:apiKey)
    const unauthRpc = await app.fetch(
      new Request("https://api.nullclear.dev/rpc/base", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] })
      }),
      testEnv
    );
    const unauthRpcJson = (await unauthRpc.json()) as any;
    expect(unauthRpcJson.error?.code).toBe(-32002);

    let upstreamBroadcastCalled = false;
    const origFetch = globalThis.fetch;
    const rpcEnv = {
      ...testEnv,
      BASE_MAINNET_RPC_URL: "https://mock-base-rpc.nullclear.test"
    };
    const safeTransferData = encodeFunctionData({
      abi: parseAbi(["function transfer(address to, uint256 value)"]),
      functionName: "transfer",
      args: ["0x1111111111111111111111111111111111111111", 10000000n]
    });
    const evilApproveData = encodeFunctionData({
      abi: parseAbi(["function approve(address spender, uint256 value)"]),
      functionName: "approve",
      args: ["0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef", (1n << 255n)]
    });
    const testSigner = privateKeyToAccount(
      "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    );
    const signedDrainerTx = await testSigner.signTransaction({
      chainId: 8453,
      to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      data: evilApproveData,
      value: 0n,
      nonce: 1,
      gas: 65000n,
      maxFeePerGas: 1000000000n,
      maxPriorityFeePerGas: 100000000n
    });

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.includes("mock-base-rpc.nullclear.test")) {
        const bodyObj = init?.body ? JSON.parse(String(init.body)) : {};
        if (bodyObj.method === "eth_blockNumber") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: bodyObj.id, result: "0x1b20700" }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
        if (bodyObj.method === "eth_sendRawTransaction" || bodyObj.method === "eth_sendTransaction") {
          upstreamBroadcastCalled = true;
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: bodyObj.id,
              result: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (bodyObj.method === "eth_simulateV1") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: bodyObj.id,
              result: [
                {
                  calls: [
                    {
                      status: "0x1",
                      gasUsed: "0xc350",
                      returnData: "0x0000000000000000000000000000000000000000000000000000000000000001",
                      logs: []
                    }
                  ]
                }
              ]
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (bodyObj.method === "eth_call" || bodyObj.method === "eth_estimateGas") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: bodyObj.id,
              result: bodyObj.method === "eth_estimateGas" ? "0xc350" : "0x0000000000000000000000000000000000000000000000000000000000000001"
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (bodyObj.method === "eth_getCode") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: bodyObj.id, result: "0x60806040" }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      // 3a. Read method passes through at 0 credits
      const readRpcRes = await app.fetch(
        new Request(`https://api.nullclear.dev/rpc/base/${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 10, method: "eth_blockNumber", params: [] })
        }),
        rpcEnv
      );
      expect(readRpcRes.status).toBe(200);
      expect(readRpcRes.headers.get("X-NullClear-Firewall")).toBe("PASSTHROUGH_READ");
      expect(readRpcRes.headers.get("x-nullclear-credits-remaining")).toBe("1999");
      const readRpcJson = (await readRpcRes.json()) as any;
      expect(readRpcJson.result).toBe("0x1b20700");

      // 3b. Signed drainer eth_sendRawTransaction is BLOCKED before reaching upstream RPC!
      const blockedBroadcastRes = await app.fetch(
        new Request(`https://api.nullclear.dev/rpc/base/${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 11,
            method: "eth_sendRawTransaction",
            params: [signedDrainerTx]
          })
        }),
        rpcEnv
      );
      expect(blockedBroadcastRes.status).toBe(200);
      expect(blockedBroadcastRes.headers.get("X-NullClear-Firewall")).toBe("BLOCKED");
      expect(upstreamBroadcastCalled).toBe(false);
      const blockedJson = (await blockedBroadcastRes.json()) as any;
      expect(blockedJson.error?.code).toBe(-32003);
      expect(blockedJson.error?.data?.recommendedAgentAction).toBe("ABORT_DRAINER_APPROVAL");

      // 3c. Safe eth_sendTransaction passes firewall and forwards to upstream RPC
      const allowedBroadcastRes = await app.fetch(
        new Request(`https://api.nullclear.dev/rpc/base/${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 12,
            method: "eth_sendTransaction",
            params: [
              {
                from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
                to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                data: safeTransferData,
                value: "0x0"
              }
            ]
          })
        }),
        rpcEnv
      );
      expect(allowedBroadcastRes.status).toBe(200);
      expect(allowedBroadcastRes.headers.get("X-NullClear-Firewall")).toBe("ALLOWED");
      expect(upstreamBroadcastCalled).toBe(true);
      const allowedJson = (await allowedBroadcastRes.json()) as any;
      expect(allowedJson.result).toBe("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");

      // 4. Cryptographic EIP-712 Policy Co-Signer (/v1/policy/register + /v1/policy/cosign)
      const regPolicyRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/policy/register", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            name: "Treasury Guard Policy",
            rules: {
              maxTaxPercent: 3,
              blockCriticalTraps: true,
              allowUnlimitedApprovals: false,
              allowedChains: ["base"]
            }
          })
        }),
        rpcEnv
      );
      expect(regPolicyRes.status).toBe(200);
      const regPolicy = (await regPolicyRes.json()) as any;
      expect(regPolicy.policyId).toMatch(/^pol_/);

      // 4a. Drainer approval denied co-signature
      const cosignDeniedRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/policy/cosign", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            policyId: regPolicy.policyId,
            chain: "base",
            from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
            to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            data: evilApproveData,
            value: "0"
          })
        }),
        rpcEnv
      );
      expect(cosignDeniedRes.status).toBe(200);
      const cosignDenied = (await cosignDeniedRes.json()) as any;
      expect(cosignDenied.approved).toBe(false);
      expect(cosignDenied.signature).toBeNull();
      expect(cosignDenied.violatedRules.length).toBeGreaterThan(0);

      // 4b. Safe transfer receives cryptographically valid EIP-712 PolicyApproval co-signature
      const cosignOkRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/policy/cosign", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            policyId: regPolicy.policyId,
            chain: "base",
            from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
            to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            data: safeTransferData,
            value: "0"
          })
        }),
        rpcEnv
      );
      expect(cosignOkRes.status).toBe(200);
      const cosignOk = (await cosignOkRes.json()) as any;
      expect(cosignOk.approved).toBe(true);
      expect(cosignOk.signature).toMatch(/^0x[a-fA-F0-9]+$/);

      const sigValid = await verifyTypedData({
        address: cosignOk.coSignerAddress,
        domain: cosignOk.eip712.domain,
        types: cosignOk.eip712.types,
        primaryType: "PolicyApproval",
        message: {
          ...cosignOk.eip712.message,
          value: BigInt(cosignOk.eip712.message.value),
          validUntil: BigInt(cosignOk.eip712.message.validUntil)
        },
        signature: cosignOk.signature
      });
      expect(sigValid).toBe(true);

      // 5. Continuous Cron Watchtower (/v1/monitors + diffMonitorSnapshots)
      const createMonRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/monitors", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            chain: "base",
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            webhookUrl: `http://127.0.0.1:${mockServerPort}/honest`
          })
        }),
        rpcEnv
      );
      expect(createMonRes.status).toBe(201);
      const createdMon = (await createMonRes.json()) as any;
      expect(createdMon.monitorId).toMatch(/^mon_/);
      expect(createdMon.baseline?.chain).toBe("base");

      // Verify snapshot diff detects proxy upgrade + tax spike + liquidity pull
      const diffAlerts = diffMonitorSnapshots(
        {
          chain: "base",
          address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
          verdict: "VERIFIED CLEAR",
          score: 99,
          isProxy: true,
          implementationAddress: "0x1111111111111111111111111111111111111111",
          buyTaxPercent: 0,
          sellTaxPercent: 0,
          liquidityUsd: 100000,
          ownerStatus: "RENOUNCED",
          capturedAt: Date.now() - 60000
        },
        {
          chain: "base",
          address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
          verdict: "CRITICAL TRAP",
          score: 5,
          isProxy: true,
          implementationAddress: "0x9999999999999999999999999999999999999999",
          buyTaxPercent: 0,
          sellTaxPercent: 50,
          liquidityUsd: 20000,
          ownerStatus: "ACTIVE_OWNER",
          capturedAt: Date.now()
        },
        DEFAULT_ALERT_RULES
      );
      expect(diffAlerts.length).toBeGreaterThanOrEqual(4);

      const listMonRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/monitors", {
          headers: { Authorization: `Bearer ${apiKey}` }
        }),
        rpcEnv
      );
      const listMon = (await listMonRes.json()) as any;
      expect(listMon.count).toBeGreaterThanOrEqual(1);

      const delMonRes = await app.fetch(
        new Request(`https://api.nullclear.dev/v1/monitors/${createdMon.monitorId}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${apiKey}` }
        }),
        rpcEnv
      );
      expect(delMonRes.status).toBe(200);

      // 6. Institutional Due-Diligence Dossier ($0.10 USDC or 10 Prepaid Pass credits)
      const dd402 = await app.fetch(
        new Request("https://api.nullclear.dev/v1/bazaar/due-diligence", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "x402scan-worker4/1"
          },
          body: JSON.stringify({ chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" })
        }),
        rpcEnv
      );
      expect(dd402.status).toBe(402);

      const ddPaidRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/bazaar/due-diligence", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({ chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" })
        }),
        rpcEnv
      );
      expect(ddPaidRes.status).toBe(200);
      const ddPaid = (await ddPaidRes.json()) as any;
      expect(ddPaid.symbol).toBe("USDC");
      expect(ddPaid.clearanceCertificate?.signature).toMatch(/^0x[a-fA-F0-9]+$/);
      expect(ddPaid.riskBreakdown?.honeypotRisk).toBe("NONE");

      // Check pass status reflects all debits (2000 - 1 - 2 - 2 - 1 - 2 - 2 - 50 - 10 = 1930)
      const statusRes = await app.fetch(
        new Request("https://api.nullclear.dev/v1/pass/status", {
          headers: { Authorization: `Bearer ${apiKey}` }
        }),
        rpcEnv
      );
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as any;
      expect(statusJson.creditsRemaining).toBe(1930);

      // 7. Hard timeoutMs budget on Guarded RPC (failMode=closed blocks, failMode=open forwards) + KV read cache
      const kvStore = new Map<string, string>();
      const mockKv = {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvStore.set(k, v);
        }
      };
      const slowRpcEnv = {
        ...testEnv,
        KV: mockKv as any,
        BASE_MAINNET_RPC_URL: "https://slow-base-rpc.nullclear.test"
      };
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (urlStr.includes("slow-base-rpc.nullclear.test")) {
          const bodyObj = init?.body ? JSON.parse(String(init.body)) : {};
          if (bodyObj.method === "eth_blockNumber") {
            return new Response(JSON.stringify({ jsonrpc: "2.0", id: bodyObj.id, result: "0x1b20701" }), {
              status: 200,
              headers: { "Content-Type": "application/json" }
            });
          }
          if (bodyObj.method === "eth_sendTransaction") {
            return new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                id: bodyObj.id,
                result: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          // Simulate slow upstream simulation RPC (> 150ms)
          await new Promise((r) => setTimeout(r, 180));
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: bodyObj.id, result: "0x" }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      // Populate & hit KV cache on read RPC call
      const kvRead1 = await app.fetch(
        new Request(`https://api.nullclear.dev/rpc/base/${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 20, method: "eth_blockNumber", params: [] })
        }),
        slowRpcEnv
      );
      expect(kvRead1.status).toBe(200);
      expect(kvStore.size).toBe(1);

      // failMode=closed + timeoutMs=50 blocks cleanly when guard exceeds budget
      const closedTimeoutRes = await app.fetch(
        new Request(`https://api.nullclear.dev/rpc/base/${apiKey}?failMode=closed&timeoutMs=50`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 21,
            method: "eth_sendTransaction",
            params: [
              {
                from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
                to: "0x1111111111111111111111111111111111111111",
                data: safeTransferData,
                value: "0x0"
              }
            ]
          })
        }),
        slowRpcEnv
      );
      expect(closedTimeoutRes.headers.get("X-NullClear-Firewall")).toBe("BLOCKED");
      const closedTimeoutJson = (await closedTimeoutRes.json()) as any;
      expect(closedTimeoutJson.error?.code).toBe(-32003);
      expect(closedTimeoutJson.error?.message).toContain("exceeded 50ms budget");

      // failMode=open + timeoutMs=50 forwards cleanly when guard exceeds budget
      const openTimeoutRes = await app.fetch(
        new Request(`https://api.nullclear.dev/rpc/base/${apiKey}?failMode=open&timeoutMs=50`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 22,
            method: "eth_sendTransaction",
            params: [
              {
                from: "0xfd74fF802EA0E735514C070AF04E0D6528deD145",
                to: "0x1111111111111111111111111111111111111111",
                data: safeTransferData,
                value: "0x0"
              }
            ]
          })
        }),
        slowRpcEnv
      );
      expect(openTimeoutRes.headers.get("X-NullClear-Firewall")).toBe("FAIL_OPEN");
      const openTimeoutJson = (await openTimeoutRes.json()) as any;
      expect(openTimeoutJson.result).toBe(
        "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("serves ops@nullclear.dev across nullclear.com and nullclear.dev and provides real-time /history & /v1/telemetry/history payment diagnostics", async () => {
    // 1. Check nullclear.com landing page & deal room for ops@nullclear.dev and organization branding
    const comRes = await app.fetch(new Request("https://nullclear.com/"), testEnv);
    expect(comRes.status).toBe(200);
    const comHtml = await comRes.text();
    expect(comHtml).toContain("ops@nullclear.dev");
    expect(comHtml).toContain("NullClear Organization");
    expect(comHtml).toContain("https://nullclear.dev/history");

    // 2. Check nullclear.dev landing page & contact manifest for ops@nullclear.dev
    const devRes = await app.fetch(new Request("https://nullclear.dev/"), testEnv);
    expect(devRes.status).toBe(200);
    const devHtml = await devRes.text();
    expect(devHtml).toContain("ops@nullclear.dev");
    expect(devHtml).toContain("/history");
    expect(devHtml).toContain("Live History &amp; Diagnostics");

    const contactRes = await app.fetch(new Request("https://nullclear.dev/contact"), testEnv);
    expect(contactRes.status).toBe(200);
    const contactJson = (await contactRes.json()) as any;
    expect(contactJson.email).toBe("ops@nullclear.dev");
    expect(contactJson.operationsEmail).toBe("ops@nullclear.dev");

    // 3. Simulate real agent product usage + directory indexer 402 probe + unfunded agent 402 challenge
    await app.fetch(
      new Request("https://api.nullclear.dev/v1/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
        headers: {
          "User-Agent": "Claude-Code-Agent/1.0",
          "CF-Connecting-IP": "198.51.100.88"
        }
      }),
      testEnv
    );

    await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/token-security", {
        headers: {
          "User-Agent": "PayAI-Bazaar/1.0 (+https://docs.payai.network/x402/facilitators/bazaar)"
        }
      }),
      testEnv
    );

    await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/wallet-risk?address=0xfd74fF802EA0E735514C070AF04E0D6528deD145", {
        headers: {
          "User-Agent": "python-requests/2.32.0"
        }
      }),
      testEnv
    );

    // 4. Query /v1/telemetry/history JSON API
    const histApiRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?filter=product_all"),
      testEnv
    );
    expect(histApiRes.status).toBe(200);
    const histJson = (await histApiRes.json()) as any;
    expect(histJson.success).toBe(true);
    expect(histJson.executiveDiagnosis.reasonsWhyNotPaying.length).toBeGreaterThanOrEqual(5);
    expect(histJson.counters24h.realProductUses).toBeGreaterThanOrEqual(1);
    expect(histJson.dailySeries.length).toBeGreaterThanOrEqual(1);
    expect(histJson.counters24h.indexerBot402Probes).toBeGreaterThanOrEqual(1);
    expect(histJson.quotaMeters.activeCallersToday).toBeGreaterThanOrEqual(1);

    const scanEv = histJson.events.find((e: any) => e.productName === "GET /v1/scan");
    expect(scanEv).toBeDefined();
    expect(scanEv.targetSubject.toLowerCase()).toContain("base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
    expect(scanEv.paymentBadge).toContain("FREE TIER");
    expect(scanEv.diagnosticReason).toContain("FREE QUOTA");

    const indexerEv = histJson.events.find((e: any) => e.paymentTier === "indexer-402-probe");
    expect(indexerEv).toBeDefined();
    expect(indexerEv.isIndexerBot).toBe(true);
    expect(indexerEv.diagnosticReason).toContain("DIRECTORY INDEXER");

    // 5. Render /history HTML tab on nullclear.dev
    const histPageRes = await app.fetch(new Request("https://nullclear.dev/history"), testEnv);
    expect(histPageRes.status).toBe(200);
    const histHtml = await histPageRes.text();
    expect(histHtml).toContain("Live Product History");
    expect(histHtml).toContain("Why Callers Aren");
    expect(histHtml).toContain("ops@nullclear.dev");
  });

  it("enforces 100% HTTP 402 conformance across /.well-known/x402 resources[], emits serviceName/tags/toolName/iconUrl, supports $1 Micro-Pass + safe BigInt, GET guard/due-diligence, and filters directory crawlers", async () => {
    const prodEnv = {
      ...testEnv,
      ENVIRONMENT: "production"
    };

    // 1. Every URL in /.well-known/x402 resources[] must return HTTP 402 with PAYMENT-REQUIRED + resource metadata
    const x402Res = await app.fetch(new Request("https://api.nullclear.dev/.well-known/x402"), prodEnv);
    expect(x402Res.status).toBe(200);
    const x402 = (await x402Res.json()) as any;
    expect(x402.resources.length).toBeGreaterThanOrEqual(14);
    for (const url of x402.resources as string[]) {
      const probeRes = await app.fetch(
        new Request(url, { headers: { "User-Agent": "x402scan-worker4/1" } }),
        prodEnv
      );
      expect(probeRes.status, `Expected 402 for ${url}`).toBe(402);
      const payReqB64 = probeRes.headers.get("PAYMENT-REQUIRED");
      expect(payReqB64, `Expected PAYMENT-REQUIRED header on ${url}`).toBeTruthy();
      const decoded = JSON.parse(Buffer.from(payReqB64!, "base64").toString("utf8"));
      expect(decoded.resource?.serviceName).toBeTruthy();
      expect(Array.isArray(decoded.resource?.tags)).toBe(true);
      expect(decoded.resource?.tags?.length).toBeGreaterThan(0);
      expect(decoded.resource?.toolName).toBeTruthy();
      expect(decoded.resource?.iconUrl).toBe("https://nullclear.dev/logo.png");
    }

    // 2. $1.00 Micro-Pass tier (default & explicit) + malformed BigInt value returns clean 402 (never 500)
    const micro402Res = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", { method: "POST" }),
      testEnv
    );
    expect(micro402Res.status).toBe(402);
    const micro402 = (await micro402Res.json()) as any;
    expect(micro402.amount).toBe("1000000");
    expect(micro402.selectedTier?.id).toBe("micro");
    expect(micro402.selectedTier?.credits).toBe(300);

    const malformedValueHeader = Buffer.from(
      JSON.stringify({
        x402Version: 2,
        payload: {
          signature: "0x" + "11".repeat(65),
          authorization: {
            from: "0x1111111111111111111111111111111111111111",
            to: "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
            value: "1.00",
            validAfter: "0",
            validBefore: String(Math.floor(Date.now() / 1000) + 300),
            nonce: "0x" + "22".repeat(32)
          }
        }
      })
    ).toString("base64");
    const malformedRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", {
        method: "POST",
        headers: { "PAYMENT-SIGNATURE": malformedValueHeader }
      }),
      prodEnv
    );
    expect(malformedRes.status).toBe(402);

    const microSig = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "1000000"
    );
    const microMintRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": microSig
        },
        body: JSON.stringify({ tier: "micro" })
      }),
      testEnv
    );
    expect(microMintRes.status).toBe(200);
    const microMint = (await microMintRes.json()) as any;
    expect(microMint.tier).toBe("micro");
    expect(microMint.creditsRemaining).toBe(300);

    // 3. GET /v1/bazaar/guard & GET /v1/bazaar/due-diligence work with defaults + query params
    const guardGetRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/guard", {
        headers: { Authorization: `Bearer ${microMint.apiKey}` }
      }),
      testEnv
    );
    expect(guardGetRes.status).toBe(200);
    const guardGetJson = (await guardGetRes.json()) as any;
    expect(guardGetJson.recommendedAgentAction).toBeTruthy();

    const ddGetRes = await app.fetch(
      new Request(
        "https://api.nullclear.dev/v1/bazaar/due-diligence?chain=base&address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        {
          headers: { Authorization: `Bearer ${microMint.apiKey}` }
        }
      ),
      testEnv
    );
    expect(ddGetRes.status).toBe(200);
    const ddGetJson = (await ddGetRes.json()) as any;
    expect(ddGetJson.symbol).toBe("USDC");
    expect(ddGetJson.clearanceCertificate?.signature).toMatch(/^0x[a-fA-F0-9]+$/);

    // 4. Directory crawlers are classified as indexers and excluded from real_agents / realProductUses
    const crawlerUas = [
      "MareLiberum/1.0 (open agent index)",
      "x402scan-worker4/1 (research; read-only)",
      "BrickBlueBot/0.1 (+https://brick.blue/bot)",
      "Agent402-Probe/1.0",
      "BotsRated-mcp-probe/0.5",
      "FaceabotProbe/1.0",
      "Mozilla/5.0 (compatible; P0-catalog/1.0)",
      "Mozilla/5.0 (compatible; ZeroBot/1.0)",
      "Mozilla/5.0 (compatible; verantis-verifier/0.2)",
      "aegis-unserved-demand/1.0",
      "tenet-boi-labels/0.1",
      "402explorer/0.1"
    ];
    for (const ua of crawlerUas) {
      await app.fetch(
        new Request("https://api.nullclear.dev/v1/scan/base/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", {
          headers: { "User-Agent": ua, "CF-Connecting-IP": "198.51.100.77" }
        }),
        testEnv
      );
    }
    const histAllRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?filter=product_all&limit=200"),
      testEnv
    );
    const histAll = (await histAllRes.json()) as any;
    for (const ua of crawlerUas) {
      const ev = histAll.events.find((e: any) => e.userAgent === ua);
      expect(ev, `Expected event for crawler ${ua}`).toBeDefined();
      expect(ev.isIndexerBot, `Expected ${ua} to be marked isIndexerBot=true`).toBe(true);
    }
    const histRealRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?filter=real_agents&limit=200"),
      testEnv
    );
    const histReal = (await histRealRes.json()) as any;
    for (const ua of crawlerUas) {
      expect(histReal.events.some((e: any) => e.userAgent === ua)).toBe(false);
    }
  });

  it("enforces strict 402 on /v1/bazaar/* for unauthenticated callers/probes, hardens bot/302/pass-status telemetry, and lets X-Payment override bot UAs", async () => {
    const prodEnv = {
      ...testEnv,
      ENVIRONMENT: "production"
    };

    // 1. All newly identified payability/monitor/probe UAs receive strict 402 on call #1 (even with Accept: text/html)
    //    and generic HTTP clients (axios/1.20.0, undici) also receive strict 402 on call #1.
    const probeAndClientUas = [
      "subPAY.ai-payability-check/1.0",
      "AnalogHubris-TrustIndex/0.2",
      "x402-census/0.1 (+https://goodmeta.co)",
      "ToolVetProbe/1.0",
      "addrbook-probe/1",
      "x402-index-liveness/1.0",
      "Mizan/0.1 (ispettore x402)",
      "agent-deals-monitor/1.0",
      "10x402-monitor/0.1",
      "SML-Authority-Engine/1.0",
      "Agensus-Probe/1.0",
      "nightshift-census/1.0",
      "OCEAN_OBSERVER/1.0",
      "TaifoonHarvester/1.0",
      "Reflectionbot/1.0",
      "ibou-search/1.0",
      "CrolBot/1.0",
      "all_agents/1.0"
    ];

    for (const ua of probeAndClientUas) {
      const res = await app.fetch(
        new Request("https://api.nullclear.dev/v1/bazaar/market-oracle?symbol=ETH", {
          headers: {
            "User-Agent": ua,
            Accept: "text/html,application/json",
            "CF-Connecting-IP": "198.51.100.201"
          }
        }),
        prodEnv
      );
      expect(res.status, `Expected strict 402 for ${ua}`).toBe(402);
      expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    }

    // Generic axios/1.20.0 and spoofed browser UA without Accept: text/html get 402 (never 200 free or 302 redirect)
    const axios402 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/verified-fetch?url=https://api.coinbase.com/v2/prices/ETH-USD/spot", {
        headers: { "User-Agent": "axios/1.20.0", "CF-Connecting-IP": "198.51.100.202" }
      }),
      prodEnv
    );
    expect(axios402.status).toBe(402);

    const spoofedChrome402 = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/inspect", {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0 Safari/537.36",
          Accept: "*/*"
        }
      }),
      prodEnv
    );
    expect(spoofedChrome402.status).toBe(402);

    // 2. Real browser navigation (Accept: text/html) gets 302 redirect, and 302 is excluded from isRealProductUse
    const browserRedirect = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/inspect", {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml"
        }
      }),
      testEnv
    );
    expect(browserRedirect.status).toBe(302);

    // 3. Payment overrides bot classification: a paid probe settles 200 and counts as SDK_AGENT + isPaid + paidSettled200
    const paidProbeSig = await createValidPaymentSignature(sellerAccount.address, "5000");
    const paidProbeRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/market-oracle?symbol=ETH", {
        headers: {
          "User-Agent": "probe.x402jp.com/1.0",
          "PAYMENT-SIGNATURE": paidProbeSig
        }
      }),
      testEnv
    );
    expect(paidProbeRes.status).toBe(200);

    // 4. GET /v1/pass/status does NOT count as paidSettled200 or isRealProductUse
    const passSig = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "1000000"
    );
    const mintRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": passSig },
        body: JSON.stringify({ tier: "micro" })
      }),
      testEnv
    );
    expect(mintRes.status).toBe(200);
    const mintJson = (await mintRes.json()) as any;

    const passStatusRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/status", {
        headers: { Authorization: `Bearer ${mintJson.apiKey}` }
      }),
      testEnv
    );
    expect(passStatusRes.status).toBe(200);

    // Verify telemetry classification in /v1/telemetry/history
    const histAllRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?filter=all&limit=200"),
      testEnv
    );
    const histAll = (await histAllRes.json()) as any;

    for (const ua of probeAndClientUas) {
      const ev = histAll.events.find((e: any) => e.userAgent === ua);
      expect(ev, `Expected event for ${ua}`).toBeDefined();
      expect(ev.actorType, `Expected ${ua} to classify as BOT_SCANNER`).toBe("BOT_SCANNER");
      expect(ev.isIndexerBot, `Expected ${ua} to have isIndexerBot=true`).toBe(true);
    }

    const paidProbeEv = histAll.events.find((e: any) => e.userAgent === "probe.x402jp.com/1.0");
    expect(paidProbeEv).toBeDefined();
    expect(paidProbeEv.actorType).toBe("SDK_AGENT");
    expect(paidProbeEv.isIndexerBot).toBe(false);
    expect(paidProbeEv.isPaid).toBe(true);
    expect(paidProbeEv.isRealProductUse).toBe(true);

    const passStatusEv = histAll.events.find((e: any) => e.path === "/v1/pass/status");
    expect(passStatusEv).toBeDefined();
    expect(passStatusEv.isPaid).toBe(false);
    expect(passStatusEv.isRealProductUse).toBe(false);

    const redirectEv = histAll.events.find((e: any) => e.path === "/v1/bazaar/inspect" && e.status === 302);
    expect(redirectEv).toBeDefined();
    expect(redirectEv.isRealProductUse).toBe(false);

    const histRealRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?filter=real_agents&limit=200"),
      testEnv
    );
    const histReal = (await histRealRes.json()) as any;
    for (const ua of probeAndClientUas) {
      expect(histReal.events.some((e: any) => e.userAgent === ua)).toBe(false);
    }
    expect(histReal.events.some((e: any) => e.userAgent === "probe.x402jp.com/1.0" && e.isPaid)).toBe(true);
    expect(histReal.events.some((e: any) => e.path === "/v1/pass/status")).toBe(false);
    expect(histReal.events.some((e: any) => e.status === 302)).toBe(false);
  });

  it("keeps SQLite expression tree depth shallow for /history D1 queries and sets edge Cache-Control headers", async () => {
    const filterSql = buildRealCallerSqlFilter();
    // Compute max paren nesting depth (must stay well below SQLite's 100-level limit)
    let depth = 0;
    let maxDepth = 0;
    for (const ch of filterSql) {
      if (ch === "(") {
        depth += 1;
        if (depth > maxDepth) maxDepth = depth;
      } else if (ch === ")") {
        depth -= 1;
      }
    }
    expect(depth).toBe(0);
    expect(maxDepth).toBeLessThanOrEqual(15);
    expect(filterSql).toContain("INSTR(LOWER(user_agent)");

    const balanced = buildBalancedSqlAnd(["a", "b", "c", "d"]);
    expect(balanced).toBe("((a AND b) AND (c AND d))");

    // Verify /history and /v1/telemetry/history emit 15s edge Cache-Control headers
    const htmlRes = await app.fetch(new Request("https://nullclear.dev/history"), testEnv);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("Cache-Control")).toContain("max-age=15");
    const html = await htmlRes.text();
    expect(html).toContain("Pause Live (15s)");

    const jsonRes = await app.fetch(new Request("https://nullclear.dev/v1/telemetry/history"), testEnv);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("Cache-Control")).toContain("max-age=15");
  });

  it("Sprint: enforces exact resource.url on 402 PAYMENT-REQUIRED, serves /receipt/:id & /v1/receipt/:id, tracks X-Agent-Label + low-balance headers, and exports /v1/pass/export (CSV/JSON) at 0 credits", async () => {
    const prodEnv = {
      ...testEnv,
      ENVIRONMENT: "production"
    };

    // 1. Unauthenticated GET /v1/bazaar/token-security returns 402 + valid PAYMENT-REQUIRED with exact requested URL
    const reqUrl =
      "https://api.nullclear.dev/v1/bazaar/token-security?chain=base&address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    const unauth402 = await app.fetch(
      new Request(reqUrl, {
        headers: { "User-Agent": "axios/1.20.0", "CF-Connecting-IP": "198.51.100.210" }
      }),
      prodEnv
    );
    expect(unauth402.status).toBe(402);
    const payReqB64 = unauth402.headers.get("PAYMENT-REQUIRED");
    expect(payReqB64).toBeTruthy();
    const decoded402 = JSON.parse(Buffer.from(payReqB64!, "base64").toString("utf8"));
    expect(decoded402.x402Version).toBe(2);
    expect(decoded402.resource.url).toBe(reqUrl);
    expect(Array.isArray(decoded402.accepts) && decoded402.accepts.length > 0).toBe(true);

    // 2. Same route with x-nullclear-free-trial: true returns 200 and decrements free quota
    const trial200 = await app.fetch(
      new Request(reqUrl, {
        headers: {
          "User-Agent": "axios/1.20.0",
          "x-nullclear-free-trial": "true",
          "CF-Connecting-IP": "198.51.100.210"
        }
      }),
      testEnv
    );
    expect(trial200.status).toBe(200);
    expect(trial200.headers.get("x-nullclear-remaining-free-calls")).toBe("9");

    // 3. Paid Bazaar call emits X-NullClear-Receipt-Url + receiptUrl and /receipt/:id & /v1/receipt/:id return 200 (404 for unknown)
    const paidSig = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "5000"
    );
    const paidRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/audit?agentId=124595", {
        headers: {
          "User-Agent": "probe.x402jp.com/1.0",
          "PAYMENT-SIGNATURE": paidSig
        }
      }),
      testEnv
    );
    expect(paidRes.status).toBe(200);
    const receiptHdr = paidRes.headers.get("X-NullClear-Receipt-Url");
    expect(receiptHdr).toMatch(/^https:\/\/nullclear\.dev\/receipt\/bazaar_/);
    const paidBody = (await paidRes.json()) as any;
    expect(paidBody.receiptUrl).toBe(receiptHdr);

    const clearingId = receiptHdr!.split("/receipt/")[1];
    const receiptJsonRes = await app.fetch(
      new Request(`https://nullclear.dev/v1/receipt/${clearingId}`),
      testEnv
    );
    expect(receiptJsonRes.status).toBe(200);
    const receiptJson = (await receiptJsonRes.json()) as any;
    expect(receiptJson.id).toBe(clearingId);
    expect(receiptJson.status).toBe("PASSED");
    expect(receiptJson.network).toBe("eip155:8453");
    expect(receiptJson.sellerAgentId).toBe("124595");

    const receiptHtmlRes = await app.fetch(
      new Request(`https://nullclear.dev/receipt/${clearingId}`, {
        headers: { Accept: "text/html" }
      }),
      testEnv
    );
    expect(receiptHtmlRes.status).toBe(200);
    const receiptHtml = await receiptHtmlRes.text();
    expect(receiptHtml).toContain(clearingId);
    expect(receiptHtml).toContain("PASSED");
    expect(receiptHtml).toContain("Base Mainnet eip155:8453");

    const receiptAcceptJsonRes = await app.fetch(
      new Request(`https://nullclear.dev/receipt/${clearingId}`, {
        headers: { Accept: "application/json" }
      }),
      testEnv
    );
    expect(receiptAcceptJsonRes.status).toBe(200);
    expect(((await receiptAcceptJsonRes.json()) as any).id).toBe(clearingId);

    const missingReceiptRes = await app.fetch(
      new Request("https://nullclear.dev/v1/receipt/nonexistent_id_123"),
      testEnv
    );
    expect(missingReceiptRes.status).toBe(404);

    // 4. Prepaid pass: X-Agent-Label sanitization, low-balance headers, and /v1/pass/export (CSV & JSON, 0 credits, excluded from paidSettled200)
    const passSig = await createValidPaymentSignature(
      "0xB586eFcCa41dF27ad3873BEcA54da0c30bf04d5c",
      "1000000"
    );
    const mintRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": passSig },
        body: JSON.stringify({ tier: "micro" })
      }),
      testEnv
    );
    expect(mintRes.status).toBe(200);
    const mintBody = (await mintRes.json()) as any;
    expect(mintBody.receiptUrl).toMatch(/^https:\/\/nullclear\.dev\/receipt\/pass_/);

    // Valid X-Agent-Label on credit-deducting call
    const taggedCall = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/audit?agentId=124595", {
        headers: {
          Authorization: `Bearer ${mintBody.apiKey}`,
          "X-Agent-Label": "treasury-bot:v2.1_prod"
        }
      }),
      testEnv
    );
    expect(taggedCall.status).toBe(200);
    expect(taggedCall.headers.get("X-NullClear-Credits-Remaining")).toBe("299");
    expect(taggedCall.headers.get("X-NullClear-Low-Balance")).toBeNull();

    // Invalid X-Agent-Label (contains space/semicolon) falls back to null
    const badLabelCall = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/audit?agentId=124595", {
        headers: {
          Authorization: `Bearer ${mintBody.apiKey}`,
          "X-Agent-Label": "bad label; DROP TABLE"
        }
      }),
      testEnv
    );
    expect(badLabelCall.status).toBe(200);
    expect(badLabelCall.headers.get("X-NullClear-Credits-Remaining")).toBe("298");

    // Exhaust below 100 credits via store to test low-balance renewal headers
    const store = getArbiterStore(testEnv);
    const passRecord = await store.getApiPassByHash(
      Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(mintBody.apiKey)))
      )
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
    );
    expect(passRecord).toBeTruthy();
    await store.consumeApiPassCredit(passRecord!.keyHash, 200); // 298 -> 98 remaining (<= 100)

    const lowBalCall = await app.fetch(
      new Request("https://api.nullclear.dev/v1/bazaar/audit?agentId=124595", {
        headers: {
          Authorization: `Bearer ${mintBody.apiKey}`,
          "X-Agent-Label": "treasury-bot:v2.1_prod"
        }
      }),
      testEnv
    );
    expect(lowBalCall.status).toBe(200);
    expect(lowBalCall.headers.get("X-NullClear-Credits-Remaining")).toBe("97");
    expect(lowBalCall.headers.get("X-NullClear-Low-Balance")).toBe("true");
    expect(lowBalCall.headers.get("X-NullClear-Renew-Url")).toBe("https://api.nullclear.dev/v1/pass/buy");

    // Unauthorized export returns 401
    const unauthExport = await app.fetch(new Request("https://api.nullclear.dev/v1/pass/export"), testEnv);
    expect(unauthExport.status).toBe(401);

    // CSV export (0 credits deducted)
    const csvRes = await app.fetch(
      new Request("https://api.nullclear.dev/v1/pass/export?format=csv&days=30", {
        headers: { Authorization: `Bearer ${mintBody.apiKey}` }
      }),
      testEnv
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText).toContain(
      "timestamp_utc,request_id,agent_label,endpoint,product_name,status,credits_deducted,receipt_url"
    );
    expect(csvText).toContain("treasury-bot:v2.1_prod");
    expect(csvText).not.toContain("DROP TABLE");

    // JSON export with ?agent= filter
    const jsonExportRes = await app.fetch(
      new Request(
        "https://api.nullclear.dev/v1/pass/export?format=json&days=30&agent=treasury-bot:v2.1_prod",
        {
          headers: { Authorization: `Bearer ${mintBody.apiKey}` }
        }
      ),
      testEnv
    );
    expect(jsonExportRes.status).toBe(200);
    const jsonExport = (await jsonExportRes.json()) as any;
    expect(jsonExport.count).toBe(2);
    expect(jsonExport.creditsRemaining).toBe(97); // 0 credits deducted by export
    expect(jsonExport.records.every((r: any) => r.agent_label === "treasury-bot:v2.1_prod")).toBe(true);

    // Verify /v1/pass/export and /receipt/:id are excluded from isPaid in telemetry
    const histAllRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?filter=all&limit=200"),
      testEnv
    );
    const histAll = (await histAllRes.json()) as any;
    const exportEv = histAll.events.find((e: any) => e.path === "/v1/pass/export");
    expect(exportEv).toBeDefined();
    expect(exportEv.isPaid).toBe(false);
    expect(exportEv.isRealProductUse).toBe(false);

    const receiptEv = histAll.events.find((e: any) => e.path === `/v1/receipt/${clearingId}`);
    expect(receiptEv).toBeDefined();
    expect(receiptEv.isPaid).toBe(false);
  });

  it("aggregates all-time clearings totals in D1ArbiterStore and falls back to last-good KV snapshot on transient D1 errors", async () => {
    const now = Date.now();
    const recentRows = Array.from({ length: 20 }, (_, i) => ({
      id: `clr_${i}`,
      network: "eip155:8453",
      buyer_address: "0x1111111111111111111111111111111111111111",
      seller_agent_id: "nullclear",
      amount: "50000",
      fee: "0",
      target_url: "https://api.nullclear.dev/v1/guard",
      status: "PASSED",
      created_at: now - i * 1000
    }));

    let failClearings = false;
    const mockDb = {
      async batch() {
        return [];
      },
      prepare(sql: string) {
        const stmt = {
          bind(..._args: unknown[]) {
            return stmt;
          },
          async all() {
            if (sql.includes("PRAGMA table_info(clearings)")) {
              return { results: [{ name: "target_address" }, { name: "target_chain" }, { name: "query_type" }] };
            }
            if (sql.includes("PRAGMA table_info(traffic_events)")) {
              return { results: [{ name: "agent_label" }, { name: "pass_id" }, { name: "credits_deducted" }, { name: "receipt_url" }] };
            }
            if (sql.includes("SELECT * FROM clearings ORDER BY created_at DESC LIMIT ?")) {
              if (failClearings) throw new Error("D1_OVERLOADED");
              return { results: recentRows };
            }
            return { results: [] };
          },
          async first() {
            if (sql.includes("total_passed_atomic") && sql.includes("FROM clearings")) {
              if (failClearings) throw new Error("D1_OVERLOADED");
              return {
                total_passed: 82,
                total_voided: 3,
                passed_24h: 12,
                passed_7d: 35,
                total_passed_atomic: 4_100_000
              };
            }
            if (sql.includes("FROM api_passes")) {
              return { total_passes: 4, total_credits: 12000 };
            }
            return null;
          },
          async run() {
            return { success: true };
          }
        };
        return stmt;
      }
    } as any;

    const d1Store = new D1ArbiterStore(mockDb);
    const report = await d1Store.getProductHistoryAndDiagnostics({ limit: 50, filter: "real_agents" });

    expect(report.degraded).toBeUndefined();
    expect(report.ledgerSummary.recentClearings.length).toBe(20);
    expect(report.ledgerSummary.totalPassedClearings).toBe(82);
    expect(report.ledgerSummary.totalVoidedClearings).toBe(3);
    expect(report.ledgerSummary.totalClearedVolumeUsdc).toBe("4.1000");
    expect(report.counters24h.paidSettled200).toBe(12);
    expect(report.counters7d.paidSettled200).toBe(35);
    expect(report.executiveDiagnosis.headline).toContain("82 settled on-chain");

    // Now test degraded D1 fallback via /v1/telemetry/history with mock KV
    const kvMap = new Map<string, string>();
    const mockKv = {
      async get(k: string) {
        return kvMap.get(k) ?? null;
      },
      async put(k: string, v: string) {
        kvMap.set(k, v);
      }
    } as any;
    const d1Env = { ...testEnv, DB: mockDb, NULLCLEAR_CACHE: mockKv };

    // 1. Healthy miss populates both v3 fresh cache and lastgood snapshot
    const okRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?limit=50&filter=real_agents"),
      d1Env
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-NullClear-Cache")).toBe("MISS");
    const okJson = (await okRes.json()) as any;
    expect(okJson.ledgerSummary.totalPassedClearings).toBe(82);

    // 2. Expire only the 60s fresh key, trigger a D1 overload, and confirm STALE_FALLBACK serves 82 (not 0)
    kvMap.delete("telemetry:history:v3:json:50:real_agents:");
    failClearings = true;
    const fallbackRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?limit=50&filter=real_agents"),
      d1Env
    );
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.headers.get("X-NullClear-Cache")).toBe("STALE_FALLBACK");
    const fallbackJson = (await fallbackRes.json()) as any;
    expect(fallbackJson.ledgerSummary.totalPassedClearings).toBe(82);
    expect(kvMap.has("telemetry:history:v3:json:50:real_agents:")).toBe(false);

    // 3. With no lastgood snapshot, degraded response must bypass caching (no-store)
    kvMap.clear();
    const bypassRes = await app.fetch(
      new Request("https://nullclear.dev/v1/telemetry/history?limit=50&filter=real_agents"),
      d1Env
    );
    expect(bypassRes.status).toBe(200);
    expect(bypassRes.headers.get("X-NullClear-Cache")).toBe("DEGRADED_BYPASS");
    expect(bypassRes.headers.get("Cache-Control")).toBe("no-store");
    expect(kvMap.size).toBe(0);
  });
});




