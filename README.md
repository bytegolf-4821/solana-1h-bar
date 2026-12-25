# solana-1h-bar

[![make.fun](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9/bytegolf-4821/solana-1h-bar/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9/bytegolf-4821/solana-1h-bar/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9)

Solana 1H Bar Paper Sprint entry for [make.fun](https://make.fun).

Deterministic momentum-rotation bot over hourly bars: equal-weight
opening, then 12-hourly rotation into the top-3 positive-momentum
symbols (EMA-filtered), cash when momentum is negative everywhere.
No randomness or wall-clock reads.

Run: `node main.ts` (reads the bars-replay protocol on stdin).
