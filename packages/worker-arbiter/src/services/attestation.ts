import { privateKeyToAccount } from "viem/accounts";
import {
  ARBITER_DOMAIN,
  ARBITER_ATTESTATION_TYPES,
  SAFEPAY_RECEIPT_DOMAIN,
  SAFEPAY_RECEIPT_TYPES,
  type ClearingAttestation,
  type SafePaySettlementReceipt,
  type SignedSafePaySettlementReceipt
} from "@nullclear/shared";

export const DEFAULT_ARBITER_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;

export interface SignedAttestationReceipt {
  attestation: ClearingAttestation;
  signature: `0x${string}`;
  arbiterAddress: `0x${string}`;
}

/**
 * Signs a clearing attestation receipt using the arbiter's private key
 */
export async function signClearingReceipt(
  attestation: ClearingAttestation,
  arbiterPrivateKey?: string
): Promise<SignedAttestationReceipt> {
  const privateKey = (arbiterPrivateKey && arbiterPrivateKey.startsWith("0x")
    ? arbiterPrivateKey
    : DEFAULT_ARBITER_KEY) as `0x${string}`;

  const account = privateKeyToAccount(privateKey);

  const signature = await account.signTypedData({
    domain: ARBITER_DOMAIN,
    types: ARBITER_ATTESTATION_TYPES,
    primaryType: "ClearingAttestation",
    message: {
      clearingId: attestation.clearingId,
      buyer: attestation.buyer,
      sellerAgentId: attestation.sellerAgentId,
      amountAtomic: BigInt(attestation.amountAtomic),
      feeAtomic: BigInt(attestation.feeAtomic),
      responseHash: attestation.responseHash,
      timestamp: BigInt(attestation.timestamp),
      cleared: attestation.cleared
    }
  });

  return {
    attestation,
    signature,
    arbiterAddress: account.address
  };
}

/**
 * Signs a SafePay Settlement Receipt using the arbiter's EIP-712 key
 */
export async function signSafePaySettlementReceipt(
  receipt: SafePaySettlementReceipt,
  arbiterPrivateKey?: string,
  chainId = 8453
): Promise<SignedSafePaySettlementReceipt> {
  const privateKey = (arbiterPrivateKey && arbiterPrivateKey.startsWith("0x")
    ? arbiterPrivateKey
    : DEFAULT_ARBITER_KEY) as `0x${string}`;

  const account = privateKeyToAccount(privateKey);

  const signature = await account.signTypedData({
    domain: {
      ...SAFEPAY_RECEIPT_DOMAIN,
      chainId
    },
    types: SAFEPAY_RECEIPT_TYPES,
    primaryType: "SafePaySettlementReceipt",
    message: {
      dealId: receipt.dealId,
      buyer: receipt.buyer,
      seller: receipt.seller,
      sellerNetAtomic: BigInt(receipt.sellerNetAtomic),
      protocolFeeAtomic: BigInt(receipt.protocolFeeAtomic),
      treasuryAddress: receipt.treasuryAddress,
      deliverableSha256: receipt.deliverableSha256,
      specHash: receipt.specHash,
      sellerTxHash: receipt.sellerTxHash,
      feeTxHash: receipt.feeTxHash,
      settledAt: BigInt(receipt.settledAt)
    }
  });

  return {
    receipt,
    signature,
    arbiterAddress: account.address
  };
}

export const GUARD_RECEIPT_DOMAIN = {
  name: "NullClearGuard",
  version: "1"
} as const;

export const GUARD_RECEIPT_TYPES = {
  GuardDecisionReceipt: [
    { name: "attestation", type: "bytes32" },
    { name: "requestSha256", type: "bytes32" },
    { name: "responseBodySha256", type: "bytes32" },
    { name: "recommendedAgentAction", type: "string" },
    { name: "guardType", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "blockNumber", type: "uint256" },
    { name: "willRevert", type: "bool" },
    { name: "estimatedGas", type: "uint256" },
    { name: "timestampIso", type: "string" },
    { name: "signedAtIso", type: "string" }
  ]
} as const;

export interface SignedGuardDecisionReceipt {
  timing: "decision_time";
  signerAddress: `0x${string}`;
  signerIdentityUrl: string;
  signature: `0x${string}`;
  eip712: {
    domain: {
      name: "NullClearGuard";
      version: "1";
      chainId: number;
    };
    types: typeof GUARD_RECEIPT_TYPES;
    primaryType: "GuardDecisionReceipt";
    message: {
      attestation: `0x${string}`;
      requestSha256: `0x${string}`;
      responseBodySha256: `0x${string}`;
      recommendedAgentAction: string;
      guardType: string;
      chainId: string;
      blockNumber: string;
      willRevert: boolean;
      estimatedGas: string;
      timestampIso: string;
      signedAtIso: string;
    };
  };
  hashSpec: {
    requestSha256: string;
    responseBodySha256: string;
  };
}

export async function sha256Hex(rawUtf8: string): Promise<`0x${string}`> {
  const bytes = new TextEncoder().encode(rawUtf8);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `0x${hex}` as `0x${string}`;
}

function isValidBytes32Hex(val: string | undefined): val is `0x${string}` {
  return typeof val === "string" && /^0x[0-9a-fA-F]{64}$/.test(val);
}

/**
 * Signs a /v1/guard decision at decision time using NullClear's arbiter EIP-712 key.
 * In production, fails closed (returns null) if ARBITER_PRIVATE_KEY is missing rather
 * than signing with the public development fallback key.
 */
export async function signGuardDecisionReceipt(params: {
  rawRequest: string;
  unsignedResponseJson: string;
  guardResult: {
    recommendedAgentAction: string;
    guardType?: string;
    willRevert?: boolean;
    estimatedGas?: number | string;
    provenance?: {
      chainId?: number | string;
      blockNumber?: number | string;
      timestampIso?: string;
      attestationSha256?: string;
    };
  };
  requestKind?: "post_body" | "get_query";
  arbiterPrivateKey?: string;
  environment?: string;
}): Promise<SignedGuardDecisionReceipt | null> {
  const hasRealKey = isValidBytes32Hex(params.arbiterPrivateKey);
  if (!hasRealKey && params.environment === "production") {
    return null;
  }

  const privateKey = (hasRealKey ? params.arbiterPrivateKey : DEFAULT_ARBITER_KEY) as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  const [requestSha256, responseBodySha256] = await Promise.all([
    sha256Hex(params.rawRequest),
    sha256Hex(params.unsignedResponseJson)
  ]);

  const rawAttestation = params.guardResult.provenance?.attestationSha256;
  const attestation = (
    isValidBytes32Hex(rawAttestation)
      ? rawAttestation
      : `0x${"0".repeat(64)}`
  ) as `0x${string}`;

  const rawChainId = params.guardResult.provenance?.chainId;
  const numericChainId =
    typeof rawChainId === "number" && Number.isFinite(rawChainId) && rawChainId > 0
      ? Math.trunc(rawChainId)
      : typeof rawChainId === "string" && /^\d+$/.test(rawChainId)
        ? Number(rawChainId)
        : 8453;

  const rawBlock = params.guardResult.provenance?.blockNumber;
  const blockNumber =
    typeof rawBlock === "number" && Number.isFinite(rawBlock) && rawBlock >= 0
      ? BigInt(Math.trunc(rawBlock))
      : typeof rawBlock === "string" && /^\d+$/.test(rawBlock)
        ? BigInt(rawBlock)
        : 0n;

  const rawGas = params.guardResult.estimatedGas;
  const estimatedGas =
    typeof rawGas === "number" && Number.isFinite(rawGas) && rawGas >= 0
      ? BigInt(Math.trunc(rawGas))
      : typeof rawGas === "string" && /^\d+$/.test(rawGas)
        ? BigInt(rawGas)
        : 0n;

  const timestampIso = String(params.guardResult.provenance?.timestampIso || new Date().toISOString());
  const signedAtIso = new Date().toISOString();
  const guardType = String(params.guardResult.guardType || "EVM_TX_GUARD");
  const recommendedAgentAction = String(params.guardResult.recommendedAgentAction || "UNKNOWN");
  const willRevert = Boolean(params.guardResult.willRevert);

  const domain = {
    ...GUARD_RECEIPT_DOMAIN,
    chainId: numericChainId
  };

  const message = {
    attestation,
    requestSha256,
    responseBodySha256,
    recommendedAgentAction,
    guardType,
    chainId: BigInt(numericChainId),
    blockNumber,
    willRevert,
    estimatedGas,
    timestampIso,
    signedAtIso
  };

  const signature = await account.signTypedData({
    domain,
    types: GUARD_RECEIPT_TYPES,
    primaryType: "GuardDecisionReceipt",
    message
  });

  return {
    timing: "decision_time",
    signerAddress: account.address,
    signerIdentityUrl: "https://api.nullclear.dev/.well-known/agent.json",
    signature,
    eip712: {
      domain,
      types: GUARD_RECEIPT_TYPES,
      primaryType: "GuardDecisionReceipt",
      message: {
        attestation,
        requestSha256,
        responseBodySha256,
        recommendedAgentAction,
        guardType,
        chainId: String(numericChainId),
        blockNumber: blockNumber.toString(),
        willRevert,
        estimatedGas: estimatedGas.toString(),
        timestampIso,
        signedAtIso
      }
    },
    hashSpec: {
      requestSha256:
        params.requestKind === "get_query"
          ? "SHA-256 of exact UTF-8 URL query string (starting with '?')"
          : "SHA-256 of exact raw UTF-8 HTTP request body bytes",
      responseBodySha256:
        "SHA-256 of exact UTF-8 JSON.stringify(responseBodyWithoutSignedReceipt) bytes"
    }
  };
}

