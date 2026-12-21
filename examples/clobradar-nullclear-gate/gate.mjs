#!/usr/bin/env node
/**
 * NullClear x CLOB Radar Fail-Closed Pre-Trade Gate Example
 * Zero dependencies, Node.js 20+.
 *
 * Dry-run with zero keys / zero cost:
 *   node examples/clobradar-nullclear-gate/gate.mjs --sample
 *
 * Live check (uses NullClear free tier + CLOB Radar public preview or paid key):
 *   node examples/clobradar-nullclear-gate/gate.mjs --to 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 --data 0x095ea7b3...
 */

const args = process.argv.slice(2);
const isSample = args.includes("--sample");

function getFlag(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : fallback;
}

const MAX_TOXICITY = Number(getFlag("--max-toxicity", "45"));
const NULLCLEAR_API = (process.env.ARBITER_URL || "https://api.nullclear.dev").replace(/\/$/, "");
const CLOBRADAR_API = "https://api.clobradar.com";

async function checkNullClear() {
  if (isSample) {
    const res = await fetch(`${NULLCLEAR_API}/v1/bazaar/guard?sample=1`);
    const json = await res.json();
    return {
      source: "nullclear-sample",
      recommendedAgentAction: json.sample?.recommendedAgentAction || "UNKNOWN",
      raw: json.sample
    };
  }

  const headers = { "Content-Type": "application/json" };
  if (process.env.NULLCLEAR_API_KEY) {
    headers["Authorization"] = `Bearer ${process.env.NULLCLEAR_API_KEY}`;
  }
  const body = {
    chain: getFlag("--chain", "base"),
    from: getFlag("--from", "0x000000000000000000000000000000000000dEaD"),
    to: getFlag("--to", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
    data: getFlag("--data", "0x0"),
    value: getFlag("--value", "0x0")
  };
  const res = await fetch(`${NULLCLEAR_API}/v1/guard`, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  const json = await res.json();
  return {
    source: "nullclear-live",
    recommendedAgentAction: json.recommendedAgentAction || "ABORT_WILL_REVERT",
    attestation: res.headers.get("X-NullClear-Attestation") || json.provenance?.attestationSha256,
    raw: json
  };
}

async function checkClobRadar() {
  const headers = {};
  if (process.env.CLOBRADAR_API_KEY) {
    headers["Authorization"] = `Bearer ${process.env.CLOBRADAR_API_KEY}`;
  }
  const qs = isSample ? "?sample=1" : `?condition_id=${encodeURIComponent(getFlag("--condition-id", ""))}`;
  const [spreadRes, toxRes] = await Promise.all([
    fetch(`${CLOBRADAR_API}/api/x402/spread-guard${qs}`, { headers }),
    fetch(`${CLOBRADAR_API}/api/x402/toxicity-check${qs}`, { headers })
  ]);

  if (spreadRes.status === 402 || toxRes.status === 402) {
    return {
      paymentRequired: true,
      spreadStatus: spreadRes.status,
      toxicityStatus: toxRes.status
    };
  }

  const spreadJson = await spreadRes.json();
  const toxJson = await toxRes.json();
  const guard = (spreadJson.sample?.guards || spreadJson.guards || [])[0] || {};
  const pool = (toxJson.sample?.pools || toxJson.pools || [])[0] || {};

  return {
    paymentRequired: false,
    guardStatus: guard.guard_status || "unknown",
    safeToQuote: Boolean(guard.safe_to_quote),
    toxicityScore: Number(pool.toxicity_score_0_100 ?? guard.toxicity_score_0_100 ?? 100),
    regimeBand: pool.regime_band || "unknown"
  };
}

async function main() {
  const [nc, cr] = await Promise.all([checkNullClear(), checkClobRadar()]);

  const nullClearOk = nc.recommendedAgentAction === "EXECUTE_SAFE";
  const clobRadarOk =
    !cr.paymentRequired &&
    cr.guardStatus === "green" &&
    cr.safeToQuote &&
    cr.toxicityScore <= MAX_TOXICITY;

  const decision = nullClearOk && clobRadarOk ? "ALLOW_EXECUTION" : "HALT_FAIL_CLOSED";

  console.log(
    JSON.stringify(
      {
        decision,
        maxToxicityThreshold: MAX_TOXICITY,
        nullclear: {
          source: nc.source,
          recommendedAgentAction: nc.recommendedAgentAction,
          attestation: nc.attestation || null,
          passed: nullClearOk
        },
        clobradar: {
          ...cr,
          passed: clobRadarOk
        }
      },
      null,
      2
    )
  );

  if (decision !== "ALLOW_EXECUTION") {
    process.exitCode = isSample ? 0 : 1;
  }
}

main().catch((err) => {
  console.error("Gate error:", err.message || err);
  process.exit(1);
});
