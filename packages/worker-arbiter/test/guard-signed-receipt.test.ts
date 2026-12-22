import { describe, it, expect } from "vitest";
import { verifyTypedData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import app from "../src/index.js";
import { sha256Hex, signGuardDecisionReceipt } from "../src/services/attestation.js";

const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const TEST_SIGNER = privateKeyToAccount(TEST_KEY).address;

describe("Decision-time EIP-712 signed /v1/guard receipts", () => {
  it("binds raw request bytes, unsigned response JSON, attestation, and verdict into a verifiable EIP-712 signature", async () => {
    const rawReq = '{\n  "chain": "base",\n  "from": "0x000000000000000000000000000000000000dEaD",\n  "to": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",\n  "data": "0x095ea7b30000000000000000000000001111111111111111111111111111111111111111ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",\n  "value": "0x0"\n}';

    const res = await app.fetch(
      new Request("https://api.nullclear.dev/v1/guard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rawReq
      }),
      {
        ENVIRONMENT: "development",
        ARBITER_PRIVATE_KEY: TEST_KEY,
        LIVE_AUTOCOPY_ENABLED: "false"
      }
    );

    expect(res.status).toBe(200);
    const body: any = await res.json();
    const { signedReceipt, ...withoutReceipt } = body;

    expect(signedReceipt).toBeDefined();
    expect(signedReceipt.timing).toBe("decision_time");
    expect(signedReceipt.signerAddress).toBe(TEST_SIGNER);
    expect(res.headers.get("X-NullClear-Receipt-Signature")).toBe(signedReceipt.signature);
    expect(res.headers.get("X-NullClear-Receipt-Signer")).toBe(TEST_SIGNER);

    // Exact raw request SHA-256 (including whitespace/newlines)
    const expectedReqHash = await sha256Hex(rawReq);
    expect(signedReceipt.eip712.message.requestSha256).toBe(expectedReqHash);
    expect(res.headers.get("X-NullClear-Request-SHA256")).toBe(expectedReqHash);

    // Exact unsigned response JSON SHA-256
    const expectedResHash = await sha256Hex(JSON.stringify(withoutReceipt));
    expect(signedReceipt.eip712.message.responseBodySha256).toBe(expectedResHash);

    // Attestation header matches EIP-712 message
    expect(signedReceipt.eip712.message.attestation).toBe(res.headers.get("X-NullClear-Attestation"));

    // Full EIP-712 verification
    const msg = signedReceipt.eip712.message;
    const valid = await verifyTypedData({
      address: signedReceipt.signerAddress,
      domain: signedReceipt.eip712.domain,
      types: signedReceipt.eip712.types,
      primaryType: "GuardDecisionReceipt",
      message: {
        ...msg,
        chainId: BigInt(msg.chainId),
        blockNumber: BigInt(msg.blockNumber),
        estimatedGas: BigInt(msg.estimatedGas)
      },
      signature: signedReceipt.signature
    });
    expect(valid).toBe(true);

    // Tampering with verdict MUST fail signature verification
    const tampered = await verifyTypedData({
      address: signedReceipt.signerAddress,
      domain: signedReceipt.eip712.domain,
      types: signedReceipt.eip712.types,
      primaryType: "GuardDecisionReceipt",
      message: {
        ...msg,
        recommendedAgentAction: "EXECUTE_SAFE",
        chainId: BigInt(msg.chainId),
        blockNumber: BigInt(msg.blockNumber),
        estimatedGas: BigInt(msg.estimatedGas)
      },
      signature: signedReceipt.signature
    });
    expect(tampered).toBe(false);
  });

  it("fails closed in production when ARBITER_PRIVATE_KEY is missing (never signs with dev fallback)", async () => {
    const receipt = await signGuardDecisionReceipt({
      rawRequest: "{}",
      unsignedResponseJson: '{"recommendedAgentAction":"ABORT_WILL_REVERT"}',
      guardResult: {
        recommendedAgentAction: "ABORT_WILL_REVERT",
        guardType: "SOLANA_TX_GUARD",
        provenance: {
          chainId: "solana",
          blockNumber: 123,
          timestampIso: "2026-12-22T10:00:00.000Z",
          attestationSha256: `0x${"a".repeat(64)}`
        }
      },
      environment: "production"
    });
    expect(receipt).toBeNull();
  });
});
