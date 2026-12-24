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

## Bundle wallets (devnet only)

`/bundler` funds up to 3 throwaway wallets and buys on a LaunchLab coin. The module is `src/bundler.js` (plus `src/vaults.js`),
ported from `sshrader/solbund`. It refuses any network but devnet, and the page does not exist on a mainnet server.

## Other settings

| Name | Meaning |
|---|---|
| `CLUSTER` | `mainnet`, anything else is devnet |
| `RPC_URL` | private mainnet RPC, kept on the server |
| `PLATFORM_ID` | your own LaunchLab platform account (create it on `/admin`) |
| `PLATFORM_WALLET` | receives the platform share of pump.fun creator fees; defaults to the address in `server.js` |
| `PUMP_PLATFORM_BPS` | that share in basis points, default 100 (1% of creator fees) |
| `FOUNDER_WALLET`, `TOKEN_CA`, `BLOCKED_WORDS` | optional |
| `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`, or `OPENAI_API_KEY` | optional AI name and logo ideas |
