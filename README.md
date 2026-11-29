# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/MakeFunX/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/MakeFunX/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's "Build the best token launch radar" bounty.
`main.ts` (Node 22, standard library only) reads the sealed DefiLlama snapshot
at `/input/snapshot.json`, ranks every protocol that records no token and is
not a wrapped or staked product of one that trades, and writes a static
dashboard to `/output`: a board ranked by implied value, a detail view with
the model's inputs and a farm plan for each protocol, and a separate Live
token view for the protocols that already trade.

The value model (`hybrid-4`) reads its multiples off the snapshot itself: each
category's comp is the median market-cap-to-TVL ratio of its trading peers,
clamped to [0.05x, 1.50x]; implied value = TVL x comp x growth (seven-day
change) x maturity (time run with no token), cross-checked by a fitted
regression. A logistic launch-odds model adds expected value (odds x implied).
Every term in all three models was tested held-out (leave-one-out / 5-fold
CV); terms that worsened the holdout error were dropped, and the dashboard's
model panel states each ablation variant's figures. The dashboard recomputes
every row from the same figures and checks it against `board.json`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Then open `out/dashboard/index.html` in a browser (it reads `out/data.js`
beside it; no network needed).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
