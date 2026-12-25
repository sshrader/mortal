# Mortal

Launch a coin on **Raydium LaunchLab** or **pump.fun** from your own wallet. Each coin gets a creature that outside trading
keeps alive. When its time runs out it dies for good and leaves a tombstone.

Status: first build. **Not yet run against a live network.** Test on devnet before mainnet.

## Run

    npm ci
    npm run build
    npm start        # http://localhost:3000
    npm test

## Deploy on Railway

1. New project, **Deploy from GitHub repo**, pick `sshrader/mortal`. `railway.json` sets the build and start commands.
2. Add a **Volume** mounted at `/data`. Without it every redeploy loses the coin list and the creatures.
3. Settings, Networking, **Generate Domain**.
4. Variables:

| Name | Value for testing |
|---|---|
| `PUBLIC_URL` | the https address from step 3 |
| `ADMIN_TOKEN` | a long random password (for `/admin` and `/bundler`) |
| `DEVNET_RPC_URL` | a private devnet RPC; the public one is heavily rate limited |
| `LIFE_START_HOURS` | `0.25`, to watch a creature die in 15 minutes |

Leave `CLUSTER` unset to stay on devnet.

## The creature

- Born with `LIFE_START_HOURS` (72). Each SOL of outside trade adds `LIFE_HOURS_PER_SOL` (24), up to `LIFE_MAX_HOURS` (168) ahead.
- A coin keeps the values it was born with.
- The launch wallet, registered bundle wallets, plain transfers and trades under 0.01 SOL do not count.
- It is this site's record (`/data/life-<network>.json`), not an on-chain one. Someone using unregistered wallets can still feed it.
- SOL-paired trades only.

## Bundle wallets

`/bundler` is laid out like the solbund bundler. Unlock it with `ADMIN_TOKEN`, then work through the steps: **Generate wallets**, **Export keys** (required before funding
on mainnet), **Fund from my wallet**, then either **Launch from the bundler** (your wallet launches the coin with a first buy, then every bundle wallet buys) or
**Buy with each wallet** on a coin you already launched here. **Sell all and send SOL home**, **Send all tokens and SOL home**, and per-wallet sell, send and return
buttons wind it up. Wallets are registered on the coin right before they buy. It is a launch followed by buys, not one atomic transaction.

- **Disclosed.** Every bundle wallet is registered on the coin before it is funded, so it is listed on the coin's page as a creator-side wallet and
  its trades never feed the creature. The page will not run without the disclosure box ticked, and a coin can have at most 3 of them.
- **Limits:** devnet 3 wallets and 2 SOL in total (your first buy up to 5 SOL); mainnet 3 wallets, 0.3 SOL each and 0.9 SOL in total (your first buy up to 1 SOL). The SOL limits are enforced in the page and in `src/bundler.js`
  (which reads the network from the RPC's genesis hash); the server caps a coin at 3 registered wallets.
- **Mainnet is off unless you turn it on.** Set `BUNDLER_MAINNET=true` (with `CLUSTER=mainnet`). Every action needs `ADMIN_TOKEN`; on mainnet it also needs
  the wallet that launched the coin, a typed ticker, and a downloaded backup file of the wallet keys before anything is funded. Start with a tiny amount.
- Every bundle buy is checked by `checkBuyTx` (`src/guard.js`) before it is signed: only this wallet pays, only LaunchLab is called, on this platform, for this coin.
- Their coins stay in those wallets; **Return SOL** moves only the SOL back. The keys are kept in the tab (and in the backup file).

The module is `src/bundler.js` (plus `src/vaults.js` and `checkBuyTx`), ported from `sshrader/solbund`.

## Other settings

| Name | Meaning |
|---|---|
| `CLUSTER` | `mainnet`, anything else is devnet |
| `RPC_URL` | private mainnet RPC, kept on the server |
| `PLATFORM_ID` | your own LaunchLab platform account (create it on `/admin`) |
| `BUNDLER_MAINNET` | `true` lets `/bundler` run on mainnet (off by default) |
| `PLATFORM_WALLET` | receives the platform share of pump.fun creator fees; defaults to the address in `server.js` |
| `PUMP_PLATFORM_BPS` | that share in basis points, default 100 (1% of creator fees) |
| `FOUNDER_WALLET`, `TOKEN_CA`, `BLOCKED_WORDS` | optional |
| `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`, or `OPENAI_API_KEY` | optional AI name and logo ideas |
