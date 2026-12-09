# token-launch-radar
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zhikangzhu10-lang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zhikangzhu10-lang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the make.fun token-radar-01 bounty: it reads the sealed DefiLlama snapshot, ranks every protocol that records no token yet by an implied value, and gives each one a concrete farm plan with costs and times. The value model, "radar-2", scores each protocol from its own snapshot figures alone — TVL times a category multiple (0.60 / 0.40 / 0.25 by tier), a seven-day growth factor, a maturity factor from how long it has run, and a multi-chain breadth factor, capped at twice its TVL — and the board covers all 40 watchlist protocols plus the early pre-token rows below the floor, with the 24 largest live-token protocols set aside in a separate live panel. Every row is described as recording "no token" per the snapshot, never as having none.

## Run it

Requires Node.js 22.18 or later. The sealed snapshot is the input; it is read, never modified.

```sh
MAKEFUN_INPUT_DIR=<snapshot dir> MAKEFUN_OUTPUT_DIR=<out> node main.ts
```

This writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
