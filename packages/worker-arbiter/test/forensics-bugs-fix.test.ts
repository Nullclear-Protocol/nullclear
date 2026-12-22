import { describe, expect, it } from "vitest";
import { pickHighestLiquidityPairForChain } from "../src/services/forensics-engine";

describe("pickHighestLiquidityPairForChain", () => {
  it("selects the deepest pair on the requested chain rather than pairs[0]", () => {
    const pairs = [
      { chainId: "base", dexId: "aerodrome", liquidity: { usd: 407_000 } },
      { chainId: "ethereum", dexId: "uniswap", liquidity: { usd: 9_000_000 } },
      { chainId: "base", dexId: "uniswap", liquidity: { usd: 659_000 } }
    ];
    const best = pickHighestLiquidityPairForChain(pairs, "base");
    expect(best?.dexId).toBe("uniswap");
    expect(best?.liquidity.usd).toBe(659_000);
  });

  it("returns null instead of falling back to another chain when no pair exists on the scanned chain", () => {
    const pairs = [
      { chainId: "ethereum", dexId: "uniswap", liquidity: { usd: 500_000 } },
      { chainId: "bsc", dexId: "pancakeswap", liquidity: { usd: 250_000 } }
    ];
    expect(pickHighestLiquidityPairForChain(pairs, "base")).toBeNull();
    expect(pickHighestLiquidityPairForChain(pairs, "solana")).toBeNull();
  });

  it("handles missing or non-finite liquidity safely and matches chainId case-insensitively", () => {
    const pairs = [
      { chainId: "Solana", dexId: "raydium", liquidity: { usd: Number.NaN } },
      { chainId: "solana", dexId: "orca", liquidity: { usd: 42_500 } },
      { chainId: "solana", dexId: "meteora" }
    ];
    const best = pickHighestLiquidityPairForChain(pairs, "solana");
    expect(best?.dexId).toBe("orca");
    expect(best?.liquidity.usd).toBe(42_500);
  });
});
