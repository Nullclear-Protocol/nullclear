/**
 * NullClear Poly Alpha Engine v6.2 — 23-Scenario Adversarial Virtual Stress Test Suite
 *
 * Imports and executes the REAL production functions in `scripts/poly-copy-runner.ts`
 * against a deterministic mocked Polymarket Data API V2 + CLOB V2 + NullClear Policy Co-Signer.
 * Zero real money, zero live API calls, 100% real production code paths.
 */
process.env.POLY_RUNNER_DISABLE_AUTO_MAIN = "true";
process.env.POLY_RUNNER_MODE = "live";
process.env.POLY_PRIVATE_KEY = "0x" + "11".repeat(32);
process.env.POLY_WALLET_ADDRESS = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
process.env.POLY_FUNDER_ADDRESS = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
process.env.POLY_TRADE_SIZE_USD = "5";
process.env.POLY_MAX_TRADE_USD = "6";
process.env.POLY_MAX_DAILY_SPEND_USD = "20";
process.env.POLY_MAX_DAILY_LOSS_USD = "10";
process.env.POLY_MAX_SLIPPAGE_CENTS = "2.0";
process.env.POLY_MAX_SPREAD_CENTS = "5.0";
process.env.POLY_ALLOW_SPORTS = "false";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evaluatePolymarketPolicy } from "@nullclear/shared";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nc-stress-"));

async function runStressSuite() {
  const runner = await import("../scripts/poly-copy-runner.ts");
  runner.CONFIG.statePath = path.join(tmpDir, "state.json");
  runner.CONFIG.journalPath = path.join(tmpDir, "journal.md");

  // Shared mock harness
  let postedOrders: any[] = [];
  let cancelledOrders: string[] = [];
  let openClobOrders: any[] = [];
  let mockFetchHandler: (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: any }> = async () => ({
    ok: false,
    status: 404,
    json: {}
  });

  const realFetch = globalThis.fetch;
  (globalThis as any).fetch = async (input: any, init?: RequestInit) => {
    const url = String(input);
    const res = await mockFetchHandler(url, init);
    return {
      ok: res.ok,
      status: res.status,
      json: async () => res.json,
      text: async () => JSON.stringify(res.json)
    };
  };

  function resetHarness() {
    postedOrders = [];
    cancelledOrders = [];
    openClobOrders = [];
    runner.__setTestHooks({
      resetThrottleTimers: true,
      clobClient: {
        Side: { BUY: "BUY", SELL: "SELL" },
        OrderType: { GTC: "GTC" },
        client: {
          getOpenOrders: async () => ({ data: openClobOrders }),
          cancelOrder: async (arg: any) => {
            const id = String(arg?.orderID || arg);
            cancelledOrders.push(id);
            openClobOrders = openClobOrders.filter((o) => String(o.id || o.orderID) !== id);
            return { ok: true };
          },
          createAndPostOrder: async (order: any, _opts: any, _type: any, postOnly: boolean) => {
            const orderID = `0xorder_${postedOrders.length + 1}_${order.side}`;
            postedOrders.push({ ...order, postOnly, orderID });
            if (postOnly) {
              openClobOrders.push({
                id: orderID,
                asset_id: order.tokenID,
                side: order.side,
                price: String(order.price),
                original_size: String(order.size),
                size_matched: "0"
              });
            }
            return { orderID };
          }
        }
      }
    });
  }

  function makeState(): any {
    return {
      startedAt: Date.now() - 3_600_000,
      lastFillAt: Date.now() - 600_000,
      seenTradeIds: [],
      warmStartedWhales: [],
      enteredAssetIds: [],
      exitedAssetIds: [],
      tpOrderAssetIds: [],
      positionOrigins: {},
      consensusSignals: {},
      pendingMakerEntries: [],
      entries: []
    };
  }

  function handleNullClearPolicy(url: string, init?: RequestInit) {
    if (!url.includes("/api/poly/terminal/execute")) return null;
    const body = JSON.parse(String(init?.body || "{}"));
    const ev = evaluatePolymarketPolicy(
      {
        userId: body.userId,
        mode: "live",
        maxTradeUsd: 6,
        maxDailySpendUsd: 20,
        maxDailyLossUsd: 10,
        maxSlippageCents: 2.0,
        maxFeeDragPct: 3.5,
        makerOnlyMode: false,
        allowedCategories: ["geopolitics", "politics", "economics", "finance", "tech", "elections", "culture", "weather", "mentions", "crypto", "other"],
        blockedCategories: ["crypto_short", "combos", "sports"],
        active: true
      },
      {
        assetId: body.assetId,
        marketTitle: body.marketTitle,
        category: body.category,
        side: body.side,
        orderSizeUsd: body.orderSizeUsd,
        triggerPrice: body.triggerPrice,
        liveBookAsk: body.liveBookAsk,
        tickSize: body.tickSize,
        postOnly: body.postOnly
      },
      body.accountStateOverride || { rolling24hSpendUsd: 0, dailyRealizedAndMtmLossUsd: 0 }
    );
    return {
      ok: true,
      status: 200,
      json: { success: true, verdict: ev.verdict, evaluation: ev, receiptUrl: "https://nullclear.dev/receipt/mock" }
    };
  }

  const whaleA = { address: "0x1111111111111111111111111111111111111111", displayName: "WhaleAlpha", grade: "A", score: 92 };
  const whaleB = { address: "0x2222222222222222222222222222222222222222", displayName: "WhaleBeta", grade: "A", score: 90 };

  let passed = 0;
  async function scenario(name: string, fn: () => Promise<void>) {
    resetHarness();
    try {
      await fn();
      passed++;
      console.log(`  PASS [${passed}/23]: ${name}`);
    } catch (err: any) {
      console.error(`  FAIL: ${name}\n   `, err?.message || err);
      process.exitCode = 1;
    }
  }

  console.log("=== NullClear Alpha Engine v6.2 — 23-Scenario Adversarial Stress Test ===");

  // 1. kaxel78 11s NegRisk CONVERSION trap — polled at +4s (too fresh!) AND at +20s (already converted!)
  await scenario("1. kaxel78 11s NegRisk CONVERSION trap blocked at BOTH +4s and +20s", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    // Poll 1: trade is only 4s old (before 11s conversion) -> must defer (not buy!)
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/activity")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              {
                type: "TRADE",
                side: "BUY",
                token_id: "tok_avengers",
                condition_id: "cond_av",
                event_slug: "highest-grossing-movie-in-2026",
                title: "Will Avengers: Doomsday be the top grossing movie of 2026?",
                price: 0.806,
                size: 341,
                usdc_size: 275,
                timestamp: nowSec - 4,
                transaction_hash: "0xtx_av_1"
              }
            ]
          }
        };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Must NOT enter at +4s before 15s settlement confirmation");
    assert.equal(state.seenTradeIds.length, 0, "Must NOT burn tradeId while deferring <15s");

    // Poll 2: trade is 20s old, whale already converted out (live OPEN position = 0 shares) -> HARD BLOCK
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/activity")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              {
                type: "TRADE",
                side: "BUY",
                token_id: "tok_avengers",
                condition_id: "cond_av",
                event_slug: "highest-grossing-movie-in-2026",
                title: "Will Avengers: Doomsday be the top grossing movie of 2026?",
                price: 0.806,
                size: 341,
                usdc_size: 275,
                timestamp: nowSec - 20,
                transaction_hash: "0xtx_av_1"
              }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes("cond_av")) {
        return { ok: true, status: 200, json: { data: [] } }; // Whale converted -> 0 open shares!
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Must HARD BLOCK when live OPEN whale position is 0 after conversion");
  });

  // 2. Runaway market adverse-selection trap (+10c slippage) MUST be blocked (NOT rested as doomed maker bid!)
  await scenario("2. Runaway market (+10c slip) blocked — never bypasses maxSlippageCents via maker bid", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_run", condition_id: "cond_run", event_slug: "tech-ipo", title: "Will Stripe IPO in 2026?", price: 0.50, size: 2000, usdc_size: 1000, timestamp: nowSec - 30, transaction_hash: "0xtx_run" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions")) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_run", status: "OPEN", current_size: 2000, current_value: 1200, event_id: "ev_run" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", bids: [{ price: "0.58", size: "500" }], asks: [{ price: "0.60", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Must BLOCK +10c runaway market instead of resting adverse-selection bid at 50c");
  });

  // 3. 1-tick tight spread on 5%-fee category -> postOnly Maker BID strictly < liveAsk (never crosses book!)
  await scenario("3. 5%-fee tech market on 1-tick spread routes as 0%-fee postOnly Maker strictly < liveAsk", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_tech", condition_id: "cond_tech", event_slug: "openai-gpt6", title: "Will OpenAI release GPT-6 in 2026?", price: 0.56, size: 2000, usdc_size: 1120, timestamp: nowSec - 30, transaction_hash: "0xtx_tech" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(whaleA.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_tech", status: "OPEN", current_size: 2000, current_value: 1120, event_id: "ev_tech" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", bids: [{ price: "0.55", size: "500" }], asks: [{ price: "0.56", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 1, "Should rest 1 maker order");
    assert.equal(postedOrders[0].postOnly, true, "Must be 0%-fee postOnly maker on 5%-fee tech category");
    assert.equal(postedOrders[0].price, 0.55, "Maker bid MUST be strictly 55c (< 56c ask) so it never crosses book");
    assert.equal(state.pendingMakerEntries.length, 1, "Must track pendingMakerEntries for 5m TTL");
  });

  // 4. Transient Data API 429/null during monitorWhalePositionExits -> MUST NOT panic-sell!
  await scenario("4. Transient Data API error during monitorWhalePositionExits NEVER panic-sells", async () => {
    const state = makeState();
    state.positionOrigins["tok_win"] = {
      whaleAddress: whaleA.address,
      whaleName: whaleA.displayName,
      conditionId: "cond_win",
      whaleInitialShares: 1000,
      entryPrice: 0.50,
      enteredAt: Date.now() - 600_000
    };
    mockFetchHandler = async (url) => {
      if (url.includes(runner.CONFIG.funderAddress)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_win", title: "Winning Macro Bet", outcome: "Yes", status: "OPEN", current_size: 10, avg_price: 0.50, current_price: 0.72 }] } };
      }
      // Whale position API returns 429 rate-limit error!
      return { ok: false, status: 429, json: { error: "rate limited" } };
    };
    await runner.monitorWhalePositionExits(state);
    assert.equal(postedOrders.length, 0, "MUST NOT panic-sell on 429 API glitch");
  });

  // 5. Genuine on-chain whale exit (CONVERSION dropping shares 1000 -> 50) requires 2 strikes, cancels TP, then sells!
  await scenario("5. Genuine whale on-chain exit confirms 2x, cancels resting TP order, and exits cleanly", async () => {
    const state = makeState();
    state.positionOrigins["tok_exit"] = {
      whaleAddress: whaleA.address,
      whaleName: whaleA.displayName,
      conditionId: "cond_exit",
      whaleInitialShares: 1000,
      entryPrice: 0.50,
      enteredAt: Date.now() - 600_000
    };
    openClobOrders = [{ id: "0xexisting_tp_sell", asset_id: "tok_exit", side: "SELL", price: "0.95", original_size: "10" }];
    mockFetchHandler = async (url) => {
      if (url.includes(runner.CONFIG.funderAddress)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_exit", title: "Macro Exit Test", outcome: "Yes", status: "OPEN", current_size: 10, avg_price: 0.50, current_price: 0.48 }] } };
      }
      if (url.includes(whaleA.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_exit", current_size: 50 }] } }; // Dropped 95%!
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", bids: [{ price: "0.47", size: "500" }], asks: [{ price: "0.49", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    // Strike 1: confirms without selling yet
    await runner.monitorWhalePositionExits(state);
    assert.equal(postedOrders.length, 0, "Strike 1 should wait for 2nd confirmation");
    assert.equal(cancelledOrders.length, 0, "Strike 1 must not cancel TP prematurely");

    // Strike 2 (60s later): cancels resting TP order and submits emergency exit SELL @ 47c!
    runner.__setTestHooks({ resetExitPollThrottleOnly: true });
    await runner.monitorWhalePositionExits(state);
    assert.deepEqual(cancelledOrders, ["0xexisting_tp_sell"], "Strike 2 MUST cancel resting TP order first");
    assert.equal(postedOrders.length, 1, "Strike 2 MUST submit emergency exit SELL");
    assert.equal(postedOrders[0].side, "SELL");
    assert.equal(postedOrders[0].price, 0.47);
  });

  // 6. Unfilled 5-minute Maker BUY TTL expires -> cancels order, clears positionOrigins, unlocks enteredAssetIds!
  await scenario("6. Expired unfilled Maker BUY cancels order & unlocks assetId for future consensus", async () => {
    const state = makeState();
    state.enteredAssetIds.push("tok_maker_exp");
    state.positionOrigins["tok_maker_exp"] = { whaleAddress: whaleA.address, whaleName: "WhaleAlpha", conditionId: "c1", whaleInitialShares: 1000, entryPrice: 0.55, enteredAt: Date.now() - 400_000 };
    state.pendingMakerEntries.push({ orderId: "0xmaker_old", assetId: "tok_maker_exp", marketTitle: "Expired Maker", createdAt: Date.now() - 400_000 });
    openClobOrders = [{ id: "0xmaker_old", asset_id: "tok_maker_exp", side: "BUY", price: "0.55", original_size: "9.09", size_matched: "0" }];

    await runner.cancelStaleMakerEntries(state);
    assert.deepEqual(cancelledOrders, ["0xmaker_old"], "Must cancel expired unfilled maker order");
    assert.equal(state.enteredAssetIds.includes("tok_maker_exp"), false, "Must unlock enteredAssetIds when 0 shares matched");
    assert.equal(state.positionOrigins["tok_maker_exp"], undefined, "Must delete stale positionOrigin when 0 shares matched");
  });

  // 7. Multi-whale 2X CONSENSUS boosts size from $5 to $6 and waives solo median floor
  await scenario("7. Multi-whale 2x Consensus boosts order size from $5 to $6", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    // Seed WhaleAlpha having already signaled tok_cons 10 min ago
    state.consensusSignals["tok_cons"] = { whales: [whaleA.address], lastSeenAt: Date.now() - 600_000 };
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(whaleB.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              // Big whale median $5000, but this trade is $250 — normally skipped on solo, ALLOWED on 2x Consensus!
              { type: "TRADE", side: "BUY", token_id: "tok_cons", condition_id: "cond_cons", event_slug: "ceasefire-treaty", title: "Will a diplomatic ceasefire treaty be signed?", price: 0.45, size: 555, usdc_size: 250, timestamp: nowSec - 30, transaction_hash: "0xtx_cons" },
              { type: "TRADE", side: "BUY", token_id: "tok_other1", usdc_size: 5000, price: 0.5, size: 10000, timestamp: nowSec - 5000, transaction_hash: "0x1" },
              { type: "TRADE", side: "BUY", token_id: "tok_other2", usdc_size: 5000, price: 0.5, size: 10000, timestamp: nowSec - 6000, transaction_hash: "0x2" },
              { type: "TRADE", side: "BUY", token_id: "tok_other3", usdc_size: 5000, price: 0.5, size: 10000, timestamp: nowSec - 7000, transaction_hash: "0x3" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(whaleB.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_cons", status: "OPEN", current_size: 555, current_value: 250, event_id: "ev_cons" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", bids: [{ price: "0.44", size: "500" }], asks: [{ price: "0.45", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleB], state, false);
    assert.equal(postedOrders.length, 1, "2x Consensus should execute");
    assert.equal(state.entries[0].sizeUsd, 6, "2x Consensus must boost order size from $5 to $6 (maxTradeUsd)");
    assert.equal(postedOrders[0].postOnly, false, "0%-fee geopolitics with 0c slippage uses fast taker fill");
  });

  // 8. Tiny probe bet from big whale ($475 vs $10,000 median) MUST be skipped!
  await scenario("8. Tiny probe bet ($475 vs $10,000 whale median) skipped on solo signal", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/activity")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_probe", condition_id: "cond_probe", event_slug: "macro-probe", title: "Will CPI beat consensus?", price: 0.50, size: 950, usdc_size: 475, timestamp: nowSec - 30, transaction_hash: "0xtx_probe" },
              { type: "TRADE", side: "BUY", token_id: "t1", usdc_size: 10000, price: 0.5, size: 20000, timestamp: nowSec - 5000, transaction_hash: "0x1" },
              { type: "TRADE", side: "BUY", token_id: "t2", usdc_size: 10000, price: 0.5, size: 20000, timestamp: nowSec - 6000, transaction_hash: "0x2" },
              { type: "TRADE", side: "BUY", token_id: "t3", usdc_size: 10000, price: 0.5, size: 20000, timestamp: nowSec - 7000, transaction_hash: "0x3" }
            ]
          }
        };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Solo $475 probe (< $2500 conviction floor for $10k-median whale) MUST be skipped");
  });

  // 9. 2-week-old unrelated leg in same event_slug does NOT falsely block fresh $15k CoffeeDespiser directional bet
  await scenario("9. 2-week-old unrelated leg in same event_slug does NOT falsely block fresh 98%-directional bet", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_new_geo", condition_id: "cond_geo", event_slug: "middle-east-2026", title: "Will diplomatic treaty be signed by Q4?", price: 0.60, size: 25000, usdc_size: 15000, timestamp: nowSec - 30, transaction_hash: "0xtx_new_geo" },
              // 14 days ago in same event_slug — should NOT trigger 10-min multi-leg burst guard!
              { type: "TRADE", side: "BUY", token_id: "tok_old_geo", condition_id: "cond_old", event_slug: "middle-east-2026", title: "Earlier treaty milestone", price: 0.30, size: 200, usdc_size: 60, timestamp: nowSec - 14 * 86400, transaction_hash: "0xtx_old" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes("event_id=ev_geo")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { token_id: "tok_new_geo", status: "OPEN", current_size: 25000, current_value: 15000, event_id: "ev_geo" },
              { token_id: "tok_old_geo", status: "OPEN", current_size: 200, current_value: 60, event_id: "ev_geo" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(whaleA.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_new_geo", status: "OPEN", current_size: 25000, current_value: 15000, event_id: "ev_geo" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", bids: [{ price: "0.59", size: "500" }], asks: [{ price: "0.60", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 1, "Fresh 99.6%-directional bet MUST NOT be falsely blocked by 2-week-old dust leg");
    assert.equal(state.entries[0].category, "geopolitics", "Must combine event_slug + marketTitle so treaty classifies as 0%-fee geopolitics");
    assert.equal(postedOrders[0].postOnly, false, "0%-fee geopolitics at 0c slip executes fast taker");
  });

  // 10. Hedged event (60% directional across 2 open legs) MUST be blocked by live event check!
  await scenario("10. Live hedged event (60% directional < 85% min) hard-blocked by event_id open position check", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/activity")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_leg1", condition_id: "cond_h1", event_slug: "fed-jan", title: "Fed cuts 25 bps?", price: 0.60, size: 1000, usdc_size: 600, timestamp: nowSec - 30, transaction_hash: "0xtx_h1" }
            ]
          }
        };
      }
      if (url.includes("event_id=ev_hedged")) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { token_id: "tok_leg1", status: "OPEN", current_size: 1000, current_value: 600, event_id: "ev_hedged" },
              { token_id: "tok_leg2", status: "OPEN", current_size: 1000, current_value: 400, event_id: "ev_hedged" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions")) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_leg1", status: "OPEN", current_size: 1000, current_value: 600, event_id: "ev_hedged" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Hedged 60%-directional event MUST be blocked");
  });

  // 11. 78c entry hitting 88c MUST NOT clip early; hitting 95c recycles cleanly!
  await scenario("11. 78c entry does NOT clip at 88c (+12%), DOES recycle at 95c (+22%)", async () => {
    const state = makeState();
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/positions")) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_78", title: "High Conviction Macro", outcome: "Yes", status: "OPEN", current_size: 6.41, avg_price: 0.78, current_price: 0.88 }] } };
      }
      if (url.includes("/api/poly/book")) {
        return { ok: true, status: 200, json: { success: true, book: { bestBid: 0.87, bestAsk: 0.89, tickSize: 0.01 } } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.checkTakeProfitLimits(state);
    assert.equal(postedOrders.length, 0, "Must NOT clip 78c winner early at 88c");

    // Now price reaches 96c (bid 95c) -> should rest 0%-fee recycle TP!
    runner.__setTestHooks({ resetThrottleTimers: true });
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/positions")) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_78", title: "High Conviction Macro", outcome: "Yes", status: "OPEN", current_size: 6.41, avg_price: 0.78, current_price: 0.96 }] } };
      }
      if (url.includes("/api/poly/book")) {
        return { ok: true, status: 200, json: { success: true, book: { bestBid: 0.95, bestAsk: 0.97, tickSize: 0.01 } } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.checkTakeProfitLimits(state);
    assert.equal(postedOrders.length, 1, "Should recycle near-resolution winner at 95c+ with 0%-fee maker sell");
    assert.equal(postedOrders[0].postOnly, true, "TP must be 0%-fee postOnly");
  });

  // 12. Sports slug bypass (`epl-liv-sun-2026-12-02`) + live daily loss breaker ($10 breached) MUST BOTH BLOCK!
  await scenario("12. Sports slug blocked + LIVE $10 daily loss circuit breaker blocks even valid macro fills", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              // Sports moneyline (not a spread, uses epl- slug!)
              { type: "TRADE", side: "BUY", token_id: "tok_epl", condition_id: "c_epl", event_slug: "epl-liv-sun-2026-12-02", title: "Will Liverpool win?", price: 0.55, size: 1000, usdc_size: 550, timestamp: nowSec - 30, transaction_hash: "0xtx_epl" },
              // Valid geopolitics bet, EXCEPT our live wallet already lost $10.50 in last 24h!
              { type: "TRADE", side: "BUY", token_id: "tok_geo_cb", condition_id: "c_geo_cb", event_slug: "nato-vote", title: "Will NATO approve resolution?", price: 0.55, size: 1000, usdc_size: 550, timestamp: nowSec - 30, transaction_hash: "0xtx_geo_cb" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(whaleA.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_geo_cb", status: "OPEN", current_size: 1000, current_value: 550, event_id: "ev_nato" }] } };
      }
      if (url.includes("/v2/positions") && url.includes(runner.CONFIG.funderAddress) && url.includes("REDEEMABLE")) {
        // Simulate -$10.50 live loss in last 24h!
        return { ok: true, status: 200, json: { data: [{ token_id: "dead_loss", status: "REDEEMABLE", total_pnl: -10.50, last_event_at: nowSec - 3600 }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", bids: [{ price: "0.54", size: "500" }], asks: [{ price: "0.55", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Sports slug AND live $10.50 daily loss circuit breaker MUST BOTH BLOCK");
    assert.equal(state.entries.length, 1, "Geopolitics trade should reach policy engine and emit BLOCKED receipt");
    assert.equal(state.entries[0].rejectionCode, "DAILY_LOSS_CIRCUIT_BREAKER", "Must reject with DAILY_LOSS_CIRCUIT_BREAKER");
  });

  // 13. Market with min_order_size = 15 (@ 70c = $10.50 > $6 maxTradeUsd) skipped cleanly before CLOB submission!
  await scenario("13. High min_order_size (15 sh @ 70c = $10.50 > $6 cap) skipped before CLOB reject", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_min15", condition_id: "c_min15", event_slug: "nato-budget", title: "Will NATO raise budget?", price: 0.70, size: 1000, usdc_size: 700, timestamp: nowSec - 30, transaction_hash: "0xtx_min15" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(whaleA.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_min15", status: "OPEN", current_size: 1000, current_value: 700, event_id: "ev_min15" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "15", bids: [{ price: "0.69", size: "500" }], asks: [{ price: "0.70", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(postedOrders.length, 0, "Must skip market whose min_order_size exceeds maxTradeUsd");
  });

  // 14. CLOB soft rejection (`success: false, errorMsg: "order crosses book"`) is detected as failure & does NOT burn enteredAssetIds!
  await scenario("14. CLOB soft rejection (success:false / errorMsg) caught cleanly without corrupting state", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    runner.__setTestHooks({
      clobClient: {
        Side: { BUY: "BUY", SELL: "SELL" },
        OrderType: { GTC: "GTC" },
        client: {
          getOpenOrders: async () => ({ data: [] }),
          createAndPostOrder: async () => ({ success: false, errorMsg: "invalid post-only order: order crosses book", orderID: "0xfake_err" })
        }
      }
    });
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_soft_err", condition_id: "c_se", event_slug: "openai-launch", title: "Will OpenAI launch agent?", price: 0.56, size: 1000, usdc_size: 560, timestamp: nowSec - 30, transaction_hash: "0xtx_se" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(whaleA.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_soft_err", status: "OPEN", current_size: 1000, current_value: 560, event_id: "ev_se" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.55", size: "500" }], asks: [{ price: "0.56", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.equal(state.enteredAssetIds.includes("tok_soft_err"), false, "Must NOT mark asset entered on CLOB soft rejection");
    assert.equal(state.positionOrigins["tok_soft_err"], undefined, "Must NOT record positionOrigin on CLOB soft rejection");
  });

  // 15. Instant whale SELL exit cancels resting TP order, uses direct CLOB book, and floors held shares (7.229 -> 7.22)!
  await scenario("15. Instant whale SELL cancels resting TP, fetches direct CLOB book, & floors shares (7.229 -> 7.22)", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    openClobOrders = [{ id: "0xresting_tp_sell_15", asset_id: "tok_inst_sell", side: "SELL", price: "0.95", original_size: "7.22" }];
    mockFetchHandler = async (url) => {
      if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "SELL", token_id: "tok_inst_sell", condition_id: "c_is", title: "Instant Sell Test", price: 0.62, size: 500, usdc_size: 310, timestamp: nowSec - 10, transaction_hash: "0xtx_inst_sell" }
            ]
          }
        };
      }
      if (url.includes(runner.CONFIG.funderAddress)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_inst_sell", title: "Instant Sell Test", outcome: "Yes", status: "OPEN", current_size: 7.229, avg_price: 0.50, current_price: 0.62 }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.61", size: "500" }], asks: [{ price: "0.63", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([whaleA], state, false);
    assert.deepEqual(cancelledOrders, ["0xresting_tp_sell_15"], "Instant whale SELL MUST cancel resting TP order first");
    assert.equal(postedOrders.length, 1, "Must submit exit SELL order");
    assert.equal(postedOrders[0].side, "SELL");
    assert.equal(postedOrders[0].price, 0.61);
    assert.equal(postedOrders[0].size, 7.22, "MUST floor 7.229 shares down to 7.22 (never round up to 7.23)");
  });

  // 16. Tier-1 Elite Passive Scale-In Detection (CoffeeDespiser pattern: 5x $45 clips = $225 cumulative -> enters ONCE at $5.50!)
  await scenario("16. Tier-1 Elite passive scale-in (5x $45 clips = $225) detected & entered ONCE at $5.50", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    const eliteCoffee = { address: "0x3333333333333333333333333333333333333333", displayName: "CoffeeMock", grade: "A", score: 90 };
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(eliteCoffee.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_scale", condition_id: "c_sc", event_slug: "ai-regulation", title: "Will EU AI Act enforcement begin?", price: 0.60, size: 75, usdc_size: 45, timestamp: nowSec - 25, transaction_hash: "0xsc1" },
              { type: "TRADE", side: "BUY", token_id: "tok_scale", condition_id: "c_sc", event_slug: "ai-regulation", title: "Will EU AI Act enforcement begin?", price: 0.60, size: 75, usdc_size: 45, timestamp: nowSec - 40, transaction_hash: "0xsc2" },
              { type: "TRADE", side: "BUY", token_id: "tok_scale", condition_id: "c_sc", event_slug: "ai-regulation", title: "Will EU AI Act enforcement begin?", price: 0.60, size: 75, usdc_size: 45, timestamp: nowSec - 60, transaction_hash: "0xsc3" },
              { type: "TRADE", side: "BUY", token_id: "tok_scale", condition_id: "c_sc", event_slug: "ai-regulation", title: "Will EU AI Act enforcement begin?", price: 0.60, size: 75, usdc_size: 45, timestamp: nowSec - 90, transaction_hash: "0xsc4" },
              { type: "TRADE", side: "BUY", token_id: "tok_scale", condition_id: "c_sc", event_slug: "ai-regulation", title: "Will EU AI Act enforcement begin?", price: 0.60, size: 75, usdc_size: 45, timestamp: nowSec - 120, transaction_hash: "0xsc5" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(eliteCoffee.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_scale", status: "OPEN", current_size: 375, current_value: 225, event_id: "ev_sc" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.59", size: "500" }], asks: [{ price: "0.60", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([eliteCoffee], state, false);
    assert.equal(postedOrders.length, 1, "Must aggregate 5x $45 scale-in clips and enter ONCE (no double-buy)");
    assert.equal(state.entries[0].sizeUsd, 5.5, "Tier-1 Elite solo order must be sized at $5.50");
  });

  // 17. Tier-1 Elite Maker-Only Leeway (+2.5c drift & 7c spread) vs Tier-2 Strict Block
  await scenario("17. Tier-1 Elite (+2.5c slip / 7c spread) forces 0%-fee postOnly Maker <=51c; Tier-2 BLOCKED", async () => {
    const state1 = makeState();
    const state2 = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    const tier2 = { address: "0x4444444444444444444444444444444444444444", displayName: "Tier2Mock", grade: "B", score: 76 };
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && (url.includes(whaleA.address) || url.includes(tier2.address))) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_leeway", condition_id: "c_lw", event_slug: "macro-cpi", title: "Will CPI print below 2.5%?", price: 0.50, size: 1000, usdc_size: 500, timestamp: nowSec - 30, transaction_hash: "0xlw1" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && (url.includes(whaleA.address) || url.includes(tier2.address))) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_leeway", status: "OPEN", current_size: 1000, current_value: 500, event_id: "ev_lw" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        // +2.5c ask drift (50c -> 52.5c) and 7.0c spread (45.5c bid / 52.5c ask)
        return { ok: true, status: 200, json: { tick_size: "0.005", min_order_size: "5", bids: [{ price: "0.455", size: "500" }], asks: [{ price: "0.525", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    // Tier-2 MUST be blocked (strict 2c slip / 5c spread)
    await runner.pollOnce([tier2], state2, false);
    assert.equal(postedOrders.length, 0, "Tier-2 whale MUST be blocked at +2.5c slip / 7c spread");

    // Tier-1 Elite MUST route strictly as 0%-fee postOnly Maker BID <= 51c (NEVER taker @ 52.5c) with 12m TTL!
    runner.__setTestHooks({ resetThrottleTimers: true });
    await runner.pollOnce([whaleA], state1, false);
    assert.equal(postedOrders.length, 1, "Tier-1 Elite should rest a protected maker bid");
    assert.equal(postedOrders[0].postOnly, true, "Tier-1 Elite leeway MUST enforce postOnly=true (never taker-chase!)");
    assert.ok(postedOrders[0].price <= 0.51, `Maker bid ${postedOrders[0].price} must be capped <= whalePrice + 1c (0.51)`);
    assert.equal(state1.pendingMakerEntries[0]?.ttlMs, runner.CONFIG.eliteMakerEntryTtlMs, "Tier-1 Elite maker TTL must be 12m");
  });

  // 18. Continuous Hourly Elite Scouting promotes newly discovered A/94 whale & swaps out lowest Tier-2 (B/74) EVEN WHEN ACTIVE!
  await scenario("18. Continuous Elite Scouting promotes new A/94 whale & replaces lowest Tier-2 (B/74) even when active", async () => {
    const state = makeState();
    state.lastFillAt = Date.now() - 10 * 60_000; // Active! Filled 10 min ago (NOT a dry spell)
    const nowSec = Math.floor(Date.now() / 1000);
    const currentWatchlist = [
      { address: "0x1111111111111111111111111111111111111111", displayName: "E1", grade: "A", score: 98 },
      { address: "0x2222222222222222222222222222222222222222", displayName: "E2", grade: "A", score: 97 },
      { address: "0x3333333333333333333333333333333333333333", displayName: "E3", grade: "A", score: 95 },
      { address: "0x4444444444444444444444444444444444444444", displayName: "E4", grade: "A", score: 90 },
      { address: "0x5555555555555555555555555555555555555555", displayName: "T2A", grade: "B", score: 78 },
      { address: "0x6666666666666666666666666666666666666666", displayName: "T2B", grade: "B", score: 76 },
      { address: "0x7777777777777777777777777777777777777777", displayName: "Weakest74", grade: "B", score: 74 }
    ];
    const risingStarAddr = "0x9999999999999999999999999999999999999999";
    mockFetchHandler = async (url) => {
      if (url.includes("/api/poly/leaderboard")) {
        return {
          ok: true,
          status: 200,
          json: {
            success: true,
            whales: [
              ...currentWatchlist.map((w) => ({ address: w.address, displayName: w.displayName, copyabilityGrade: w.grade, copyabilityScore: w.score, netCopierPnlUsd: 100000, redFlagCount: 0, whaleArchetype: "DIRECTIONAL_ALPHA" })),
              { address: risingStarAddr, displayName: "RisingAlpha94", copyabilityGrade: "A", copyabilityScore: 94, netCopierPnlUsd: 420000, redFlagCount: 0, whaleArchetype: "DIRECTIONAL_ALPHA" }
            ]
          }
        };
      }
      if (url.includes("/v2/activity") && url.includes(risingStarAddr)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_star", event_slug: "fed-rate", title: "Will Fed cut 25bps?", price: 0.55, size: 100, usdc_size: 55, timestamp: nowSec - 3600 },
              { type: "TRADE", side: "BUY", token_id: "tok_star", event_slug: "fed-rate", title: "Will Fed cut 25bps?", price: 0.55, size: 150, usdc_size: 82.5, timestamp: nowSec - 3000 }
            ]
          }
        };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    const updated = await runner.adaptWatchlist(currentWatchlist, currentWatchlist, state);
    assert.equal(updated.length, 7, "Watchlist size stays focused at 7");
    assert.equal(updated.some((w) => w.address === risingStarAddr), true, "Must promote new A/94 RisingAlpha94");
    assert.equal(updated.some((w) => w.displayName === "Weakest74"), false, "Must evict lowest Tier-2 whale (Weakest74)");
  });

  // 19. No-Dilution Dry Spell: NEVER promotes score < 85 whales even after 14h quiet!
  await scenario("19. Dry spell (14h quiet) NEVER dilutes with score 72-84 whales (strict >=85 Grade-A floor)", async () => {
    const state = makeState();
    state.lastFillAt = Date.now() - 14 * 3_600_000; // 14h quiet!
    const nowSec = Math.floor(Date.now() / 1000);
    const core = [
      { address: "0x1111111111111111111111111111111111111111", displayName: "E1", grade: "A", score: 98 },
      { address: "0x2222222222222222222222222222222222222222", displayName: "E2", grade: "A", score: 97 }
    ];
    mockFetchHandler = async (url) => {
      if (url.includes("/api/poly/leaderboard")) {
        return {
          ok: true,
          status: 200,
          json: {
            success: true,
            whales: [
              ...core.map((w) => ({ address: w.address, displayName: w.displayName, copyabilityGrade: w.grade, copyabilityScore: w.score, netCopierPnlUsd: 500000, redFlagCount: 0, whaleArchetype: "DIRECTIONAL_ALPHA" })),
              { address: "0x8888888888888888888888888888888888888888", displayName: "Mediocre78", copyabilityGrade: "B", copyabilityScore: 78, netCopierPnlUsd: 90000, redFlagCount: 0, whaleArchetype: "DIRECTIONAL_ALPHA" }
            ]
          }
        };
      }
      if (url.includes("/v2/activity")) {
        return {
          ok: true,
          status: 200,
          json: { data: [{ type: "TRADE", side: "BUY", token_id: "t1", event_slug: "macro", title: "Macro?", price: 0.5, size: 600, usdc_size: 300, timestamp: nowSec - 1800 }] }
        };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    const updated = await runner.adaptWatchlist(core, core, state);
    assert.equal(updated.length, 2, "MUST NOT dilute watchlist with B/78 whale during dry spell");
    assert.equal(updated.some((w) => w.displayName === "Mediocre78"), false);
  });

  // 20. Tokor Replay: Cross-Event ETH Ladder (26 legs across other events) BLOCKED, while SAME whale's standalone Oil bet is ALLOWED!
  await scenario("20. Tokor Replay: Cross-event ETH ladder BLOCKED while same whale's standalone Oil thesis ALLOWED", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    const hybridTokor = { address: "0x5555555555555555555555555555555555555555", displayName: "TokorMock", grade: "B", score: 76 };
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(hybridTokor.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              // Trade A: ETH > $1,600 on Dec 6 (single leg in event 1479392, but whale holds 4+ ETH legs across other events!)
              { type: "TRADE", side: "BUY", token_id: "tok_eth_1600", condition_id: "cond_eth1600", event_slug: "ethereum-above-on-december-6-2026", title: "Will the price of Ethereum be above $1,600 on December 6?", price: 0.61, size: 500, usdc_size: 305, timestamp: nowSec - 30, transaction_hash: "0xeth1" },
              // Trade B: Standalone Crude Oil ATH [No] ($2,600 conviction, 1 Oil leg = 100% of Oil book!)
              { type: "TRADE", side: "BUY", token_id: "tok_oil_ath", condition_id: "cond_oil", event_slug: "crude-oil-ath-2027", title: "Will Crude Oil reach a new all-time high by March 31?", price: 0.78, size: 3333, usdc_size: 2600, timestamp: nowSec - 35, transaction_hash: "0xoil1" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(hybridTokor.address)) {
        if (url.includes("condition=cond_eth1600")) {
          return { ok: true, status: 200, json: { data: [{ token_id: "tok_eth_1600", title: "Will the price of Ethereum be above $1,600 on December 6?", status: "OPEN", current_size: 500, current_value: 305, event_id: "1479392" }] } };
        }
        if (url.includes("event_id=1479392")) {
          // 100% directional inside event 1479392! (The exact blindspot that let ETH through earlier!)
          return { ok: true, status: 200, json: { data: [{ token_id: "tok_eth_1600", status: "OPEN", current_size: 500, current_value: 305, event_id: "1479392" }] } };
        }
        if (url.includes("condition=cond_oil") || url.includes("event_id=435099")) {
          return { ok: true, status: 200, json: { data: [{ token_id: "tok_oil_ath", title: "Will Crude Oil reach a new all-time high by March 31?", status: "OPEN", current_size: 3333, current_value: 2600, event_id: "435099" }] } };
        }
        // Full open book (limit=100): 4+ ETH legs across OTHER events ($115K) + 1 standalone Oil leg ($2,600)
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { token_id: "tok_eth_3500", title: "Will Ethereum reach $3,500 by December 31, 2026?", status: "OPEN", current_size: 68000, current_value: 68000, event_id: "89519" },
              { token_id: "tok_eth_1500_dip", title: "Will Ethereum dip to $1,500 by December 31, 2026?", status: "OPEN", current_size: 30000, current_value: 24383, event_id: "89519" },
              { token_id: "tok_eth_1250_dip", title: "Will Ethereum dip to $1,250 by December 31, 2026?", status: "OPEN", current_size: 33000, current_value: 21220, event_id: "89519" },
              { token_id: "tok_eth_1800", title: "Will Ethereum reach $1,800 November 30-December 6?", status: "OPEN", current_size: 2800, current_value: 2660, event_id: "1482306" },
              { token_id: "tok_eth_1600", title: "Will the price of Ethereum be above $1,600 on December 6?", status: "OPEN", current_size: 500, current_value: 305, event_id: "1479392" },
              { token_id: "tok_oil_ath", title: "Will Crude Oil reach a new all-time high by March 31?", status: "OPEN", current_size: 3333, current_value: 2600, event_id: "435099" }
            ]
          }
        };
      }
      if (url.includes("clob.polymarket.com/book")) {
        if (url.includes("tok_oil_ath")) {
          return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.77", size: "500" }], asks: [{ price: "0.78", size: "500" }] } };
        }
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.60", size: "500" }], asks: [{ price: "0.61", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([hybridTokor], state, false);
    assert.equal(postedOrders.length, 1, "Must block ETH ladder leg AND still copy standalone Oil thesis from same whale");
    assert.equal(postedOrders[0].tokenID, "tok_oil_ath", "Only the clean standalone Oil bet should execute");
  });

  // 21. Asset-Scoped MERGE Filter: 18% BTC MERGEs block BTC trades ONLY, leaving clean macro/diplomatic trades ALLOWED!
  await scenario("21. Asset-scoped MERGE filter blocks BTC trades only while allowing clean macro trade from same whale", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    const hybridMerge = { address: "0x6666666666666666666666666666666666666666", displayName: "HybridMerge", grade: "B", score: 78 };
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(hybridMerge.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              // 4 BTC MERGEs out of 20 events = 20% MERGE ratio (strictly in BTC)
              { type: "MERGE", title: "Will Bitcoin dip to $54,000?", event_slug: "btc-dip", timestamp: nowSec - 200 },
              { type: "MERGE", title: "Will Bitcoin dip to $52,000?", event_slug: "btc-dip", timestamp: nowSec - 250 },
              { type: "MERGE", title: "Will Bitcoin reach $60,000?", event_slug: "btc-high", timestamp: nowSec - 300 },
              { type: "MERGE", title: "Will Bitcoin reach $62,000?", event_slug: "btc-high", timestamp: nowSec - 350 },
              // Candidate 1: BTC trade -> MUST be blocked by asset-scoped MERGE filter!
              { type: "TRADE", side: "BUY", token_id: "tok_btc_new", condition_id: "c_btc", event_slug: "btc-dec-6", title: "Will Bitcoin be above $55,000 on Dec 6?", price: 0.55, size: 1000, usdc_size: 550, timestamp: nowSec - 25, transaction_hash: "0xbtc_a" },
              // Candidate 2: Unrelated diplomatic treaty trade -> MUST be ALLOWED!
              { type: "TRADE", side: "BUY", token_id: "tok_treaty_clean", condition_id: "c_tr", event_slug: "eu-trade-treaty", title: "Will EU ratify trade treaty by Q4?", price: 0.60, size: 2000, usdc_size: 1200, timestamp: nowSec - 25, transaction_hash: "0xtr_a" },
              ...Array.from({ length: 14 }, (_, i) => ({ type: "REDEEM", title: "Old", timestamp: nowSec - 5000 - i * 10 }))
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(hybridMerge.address)) {
        return { ok: true, status: 200, json: { data: [{ token_id: "tok_treaty_clean", title: "Will EU ratify trade treaty by Q4?", status: "OPEN", current_size: 2000, current_value: 1200, event_id: "ev_tr" }] } };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.59", size: "500" }], asks: [{ price: "0.60", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([hybridMerge], state, false);
    assert.equal(postedOrders.length, 1, "Must block BTC trade and allow clean unrelated diplomatic trade");
    assert.equal(postedOrders[0].tokenID, "tok_treaty_clean");
  });

  // 22. Open-Book Portfolio Conviction Floor: $300 scratch-off on a $200K open book BLOCKED as WHALE_DUST_VS_BOOK!
  await scenario("22. Open-book conviction floor blocks $300 scratch-off on $200K Tier-2 portfolio", async () => {
    const state = makeState();
    const nowSec = Math.floor(Date.now() / 1000);
    const bigBookTier2 = { address: "0x7777777777777777777777777777777777777777", displayName: "BigBookB", grade: "B", score: 75 };
    mockFetchHandler = async (url, init) => {
      const p = handleNullClearPolicy(url, init);
      if (p) return p;
      if (url.includes("/v2/activity") && url.includes(bigBookTier2.address)) {
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { type: "TRADE", side: "BUY", token_id: "tok_scratch", condition_id: "c_scr", event_slug: "minor-election", title: "Will candidate X win minor primary?", price: 0.50, size: 600, usdc_size: 300, timestamp: nowSec - 30, transaction_hash: "0xscr1" }
            ]
          }
        };
      }
      if (url.includes("/v2/positions") && url.includes(bigBookTier2.address)) {
        if (url.includes("condition=c_scr") || url.includes("event_id=ev_scr")) {
          return { ok: true, status: 200, json: { data: [{ token_id: "tok_scratch", title: "Will candidate X win minor primary?", status: "OPEN", current_size: 600, current_value: 300, event_id: "ev_scr" }] } };
        }
        // $200K open portfolio across 6 major positions -> 0.5% floor = $1,000 -> $300 scratch-off blocked!
        return {
          ok: true,
          status: 200,
          json: {
            data: [
              { token_id: "p1", title: "Pos 1", status: "OPEN", current_size: 50000, current_value: 50000 },
              { token_id: "p2", title: "Pos 2", status: "OPEN", current_size: 40000, current_value: 40000 },
              { token_id: "p3", title: "Pos 3", status: "OPEN", current_size: 40000, current_value: 40000 },
              { token_id: "p4", title: "Pos 4", status: "OPEN", current_size: 35000, current_value: 35000 },
              { token_id: "p5", title: "Pos 5", status: "OPEN", current_size: 35000, current_value: 35000 },
              { token_id: "tok_scratch", title: "Will candidate X win minor primary?", status: "OPEN", current_size: 600, current_value: 300 }
            ]
          }
        };
      }
      if (url.includes("clob.polymarket.com/book")) {
        return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.49", size: "500" }], asks: [{ price: "0.50", size: "500" }] } };
      }
      return { ok: true, status: 200, json: { data: [] } };
    };
    await runner.pollOnce([bigBookTier2], state, false);
    assert.equal(postedOrders.length, 0, "Must block $300 scratch-off on $200K Tier-2 open portfolio");
  });

  // 23. $4 Test Size + 5-Share Minimum & Taker Share-Fee Buffer Safety ($4 base / $5 maxTradeUsd)
  await scenario("23. $4 test sizing cleanly respects 5-share min & +3% taker share-fee buffer up to 86c", async () => {
    const prevTrade = runner.CONFIG.tradeSizeUsd;
    const prevMax = runner.CONFIG.maxTradeUsd;
    runner.CONFIG.tradeSizeUsd = 4;
    runner.CONFIG.maxTradeUsd = 5;
    try {
      const state = makeState();
      const nowSec = Math.floor(Date.now() / 1000);
      mockFetchHandler = async (url, init) => {
        const p = handleNullClearPolicy(url, init);
        if (p) return p;
        if (url.includes("/v2/activity") && url.includes(whaleA.address)) {
          return {
            ok: true,
            status: 200,
            json: {
              data: [
                // 86c geopolitics (0% fee, fast taker) -> 5.15 shares @ 86c = $4.43 (<= $5 maxTradeUsd, protects against dust!)
                { type: "TRADE", side: "BUY", token_id: "tok_86c", condition_id: "c_86", event_slug: "peace-accord", title: "Will peace accord be ratified?", price: 0.86, size: 1000, usdc_size: 860, timestamp: nowSec - 30, transaction_hash: "0x86c" }
              ]
            }
          };
        }
        if (url.includes("/v2/positions") && url.includes(whaleA.address)) {
          return { ok: true, status: 200, json: { data: [{ token_id: "tok_86c", title: "Will peace accord be ratified?", status: "OPEN", current_size: 1000, current_value: 860, event_id: "ev_86" }] } };
        }
        if (url.includes("clob.polymarket.com/book")) {
          return { ok: true, status: 200, json: { tick_size: "0.01", min_order_size: "5", bids: [{ price: "0.85", size: "500" }], asks: [{ price: "0.86", size: "500" }] } };
        }
        return { ok: true, status: 200, json: { data: [] } };
      };
      await runner.pollOnce([whaleA], state, false);
      assert.equal(postedOrders.length, 1, "$4 base / $5 cap must execute cleanly at 86c");
      assert.ok(postedOrders[0].size >= 5.15, `Taker BUY shares (${postedOrders[0].size}) must include +3% buffer >= 5.15`);
      assert.ok(state.entries[0].sizeUsd <= 5, `Order spend ($${state.entries[0].sizeUsd}) must stay <= $5 maxTradeUsd`);
    } finally {
      runner.CONFIG.tradeSizeUsd = prevTrade;
      runner.CONFIG.maxTradeUsd = prevMax;
    }
  });

  globalThis.fetch = realFetch;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\n=== STRESS SUITE COMPLETE: ${passed}/23 SCENARIOS PASSED ===`);
}

runStressSuite();
