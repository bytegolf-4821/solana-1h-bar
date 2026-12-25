// Solana 1H Bar paper bot: momentum rotation over hourly bars.
//
// The final window is 72 hourly bars with no warm-up, scored by net PnL
// against an equal-weight buy-and-hold baseline, with guardrails of at
// least 8 trades and max drawdown <= 25%.
//
// Strategy:
//   - Bar 0: buy an equal slice of every priced symbol (same opening
//     exposure as the baseline, and the trade count is covered early).
//   - Every 12 bars: rank symbols by 24h momentum (or all history so
//     far when shorter), penalising symbols trading below their EMA12.
//     Hold only the top 3 with positive momentum, each capped at 25% of
//     equity; when nothing has positive momentum, rotate to cash, which
//     beats buy-and-hold in a falling window.
//   - Rebalance trims overweight positions and tops up underweight ones,
//     skipping dust so fees stay small.
//
// Fully deterministic: no randomness, no wall clock, fixed sort keys, so
// the two graded executions produce byte-identical action logs.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 24;
const TOP_K = 3;
const REBALANCE_EVERY = 12;
const EMA_PERIOD = 12;
const EMA_PENALTY = 0.05;
const MAX_WEIGHT = 0.25;
const MAX_SLIPPAGE_BPS = 250;
const DUST_FRACTION = 0.001;

const closes = new Map<string, number[]>();
let opened = false;

function momentum(symbol: string): number {
  const series = closes.get(symbol) ?? [];
  if (series.length < 2) return 0;
  const lookback = Math.min(LOOKBACK, series.length - 1);
  const past = series[series.length - 1 - lookback];
  const now = series[series.length - 1];
  let score = past > 0 ? now / past - 1 : 0;
  const k = 2 / (EMA_PERIOD + 1);
  let ema = series[0];
  for (let i = 1; i < series.length; i++) ema = series[i] * k + ema * (1 - k);
  if (now < ema) score -= EMA_PENALTY;
  return score;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const series = closes.get(bar.symbol) ?? [];
      series.push(Number(BigInt(bar.c)));
      closes.set(bar.symbol, series);
    }
    if (state.warmingUp) return [];

    const equity = Number(state.equity);
    const minNotional = Number(BigInt(state.hello.fees.min_notional_quote_units));
    const priced = state.hello.symbols
      .map((s) => s.symbol)
      .filter((symbol) => state.close(symbol) !== null)
      .sort();

    // Target notional per symbol, in quote units.
    const target = new Map<string, number>();
    if (!opened) {
      if (priced.length === 0) return [];
      opened = true;
      const slice = Math.min(equity / priced.length, equity * MAX_WEIGHT);
      for (const symbol of priced) target.set(symbol, slice);
    } else {
      if (state.seq % REBALANCE_EVERY !== 0) return [];
      const ranked = priced
        .map((symbol) => ({ symbol, score: momentum(symbol) }))
        .sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
      const picks = ranked.slice(0, TOP_K).filter((r) => r.score > 0);
      if (picks.length > 0) {
        const weight = Math.min(MAX_WEIGHT, 0.95 / picks.length);
        for (const pick of picks) target.set(pick.symbol, equity * weight);
      }
    }

    const orders: OrderInput[] = [];
    const dust = equity * DUST_FRACTION;
    // Sells first: trim or exit anything above target. Sell proceeds do
    // not fund buys in the same reply, so buys are sized off current cash.
    for (const [symbol, position] of [...state.positions.entries()].sort()) {
      const value = Number(state.value(symbol, position.qty));
      const goal = target.get(symbol) ?? 0;
      if (value - goal > dust && position.qty > 0n) {
        const fraction = Math.min(1, (value - goal) / value);
        const qty = (position.qty * BigInt(Math.floor(fraction * 1_000_000))) / 1_000_000n;
        if (qty > 0n) {
          orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }
    let cashLeft = Number(state.cash);
    for (const symbol of [...target.keys()].sort()) {
      const goal = target.get(symbol) ?? 0;
      const held = state.positions.get(symbol);
      const value = held ? Number(state.value(symbol, held.qty)) : 0;
      const room = Number(state.weightRoom(symbol));
      const buy = Math.min(goal - value, cashLeft, room);
      if (buy > dust && buy >= minNotional) {
        const notional = BigInt(Math.floor(buy));
        orders.push({
          side: 'buy',
          symbol,
          notional_quote_units: notional,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        });
        cashLeft -= buy;
      }
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
