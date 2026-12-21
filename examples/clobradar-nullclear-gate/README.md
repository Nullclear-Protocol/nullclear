# NullClear × CLOB Radar Fail-Closed Pre-Trade Gate

Zero-dependency Node.js 20+ example pairing:
1. **NullClear (`POST /v1/guard`)** for pre-sign tx / approval / honeypot security (`EXECUTE_SAFE` required).
2. **CLOB Radar (`GET /api/x402/spread-guard` `$0.002` & `GET /api/x402/toxicity-check` `$0.005`)** for live Polymarket book microstructure (`guard_status === "green"`, `safe_to_quote === true`, `toxicity_score_0_100 <= threshold`).

If either layer flags risk or cannot verify, the gate returns `HALT_FAIL_CLOSED`.

## Run Zero-Cost Sample Dry-Run

```bash
node examples/clobradar-nullclear-gate/gate.mjs --sample
```

## Run Against Live Endpoints

```bash
NULLCLEAR_API_KEY=nc_live_... \
CLOBRADAR_API_KEY=cyr_live_... \
node examples/clobradar-nullclear-gate/gate.mjs \
  --chain base \
  --to 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 \
  --data 0x0 \
  --condition-id 0x... \
  --max-toxicity 45
```
