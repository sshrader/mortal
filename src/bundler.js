// Bundle-wallet module, ported from sshrader/solbund (lib/launchlab/bundle.ts and guard.ts). It runs on devnet, and on mainnet when the
// server has BUNDLER_MAINNET=true. The network is read from the connection's genesis hash, never from a setting the page could change,
// and the limits below apply per network. Every buy and sell is checked by guard.js before it is signed. To reuse it elsewhere, take this
// file, guard.js's checkBuyTx and vaults.js.
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import {
  NATIVE_MINT, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createTransferCheckedInstruction,
  getAssociatedTokenAddressSync, getMint
} from '@solana/spl-token';
import { DEV_API_URLS, Raydium, TxVersion } from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { vaultPair, withUpgradedVaults } from './vaults.js';
import { checkBuyTx } from './guard.js';
import { sendAndPoll } from './common.js';

const GENESIS = { devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d' };
// Limits per network. On mainnet: 3 wallets, 0.3 SOL each, 0.9 SOL in total, and buying stops once the creator side holds 5% of the supply.
export const LIMITS = {
  devnet: { wallets: 3, each: 2, total: 2, creatorSidePct: 100 },
  mainnet: { wallets: 3, each: 0.3, total: 0.9, creatorSidePct: 5 }
};
export const MAX_WALLETS = 3;
export const MAX_TOTAL_SOL = 2; // devnet; see LIMITS for mainnet
const FEE = 5000;
const MIN_EACH = 0.03; // a buy plus the rent of the temporary accounts needs a little more than nothing

async function clusterOf(conn) {
  const g = await conn.getGenesisHash();
  const found = Object.keys(GENESIS).find((k) => GENESIS[k] === g);
  if (!found) throw new Error('The bundler only runs on devnet or mainnet.');
  return found;
}
async function tokenProgramOf(conn, mint) {
  const info = await conn.getAccountInfo(new PublicKey(mint));
  if (!info) throw new Error('That mint was not found on this network.');
  return info.owner;
}

export const newWallets = (n) => Array.from({ length: Math.max(1, Math.min(MAX_WALLETS, Math.floor(n) || 1)) }, () => Keypair.generate());

async function sendLegacy(conn, tx, payer) {
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = latest.blockhash;
  tx.sign(payer);
  return sendAndPoll(conn, tx.serialize(), latest.lastValidBlockHeight);
}

// SOL and coin balances of the bundle wallets, for the page to show. `mint` can be empty before a coin exists.
// sol is in SOL; raw is the token amount in base units (a string) with its decimals; tokens is the same in whole coins.
export async function balances(conn, wallets, mint) {
  let mintKey = null, tp = null, decimals = 6;
  if (mint) {
    mintKey = new PublicKey(mint);
    tp = await tokenProgramOf(conn, mint);
    decimals = (await getMint(conn, mintKey, 'confirmed', tp)).decimals;
  }
  return Promise.all(wallets.map(async (kp) => {
    const sol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
    let raw = '0';
    if (mintKey) {
      try { raw = (await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mintKey, kp.publicKey, false, tp))).value.amount; } catch (e) { /* no token account yet */ }
    }
    return { address: kp.publicKey.toBase58(), sol, raw, decimals, tokens: Number(raw) / 10 ** decimals };
  }));
}

// One approval in the main wallet sends SOL to every bundle wallet.
export async function fundWallets(conn, wallet, user, wallets, solEach) {
  const lim = LIMITS[await clusterOf(conn)];
  if (!(solEach >= MIN_EACH) || solEach > lim.each + 1e-9 || wallets.length > lim.wallets || solEach * wallets.length > lim.total + 1e-9)
    throw new Error('At most ' + lim.wallets + ' wallets, ' + lim.each + ' SOL each and ' + lim.total + ' SOL in total (at least ' + MIN_EACH + ' each).');
  const from = new PublicKey(user), latest = await conn.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: from, recentBlockhash: latest.blockhash });
  for (const w of wallets) tx.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: w.publicKey, lamports: Math.round(solEach * LAMPORTS_PER_SOL) }));
  const signed = await wallet.signTransaction(tx);
  return sendAndPoll(conn, signed.serialize(), latest.lastValidBlockHeight);
}

async function loadRaydium(conn, kp, cluster) {
  return Raydium.load({ connection: conn, owner: kp, cluster, ...(cluster === 'devnet' ? { urlConfigs: DEV_API_URLS } : {}), disableFeatureCheck: true, disableLoadToken: true, blockhashCommitment: 'confirmed' });
}

// Dry-runs what the SDK built, checks it, signs it with the wallet and sends it. `lamports` is the most SOL it may spend.
async function sendChecked(conn, kp, out, { cluster, program, platform, mint, creator, lamports }) {
  let tx = out.transaction || (out.transactions && out.transactions[0]);
  if (!tx) throw new Error('The SDK did not return a transaction.');
  const simulate = (t) => conn.simulateTransaction(t, { sigVerify: false, replaceRecentBlockhash: true });
  let sim = await simulate(tx);
  // Only the devnet program derives its fee vaults the newer way; mainnet is left exactly as the SDK built it.
  if (cluster === 'devnet' && sim.value.err && /"Custom":6002/.test(JSON.stringify(sim.value.err))) {
    tx = await withUpgradedVaults(conn, tx, program, [vaultPair.platform(program, platform, NATIVE_MINT), vaultPair.creator(program, new PublicKey(creator), NATIVE_MINT)]);
    sim = await simulate(tx);
  }
  if (sim.value.err) throw new Error('The network rejected it: ' + JSON.stringify(sim.value.err) + ' ' + (sim.value.logs || []).slice(-3).join(' | '));
  await checkBuyTx(conn, tx, { wallet: kp.publicKey, mint, program, platform, lamports });
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.message.recentBlockhash = latest.blockhash;
  tx.sign([kp, ...(out.signers || [])]);
  return sendAndPoll(conn, tx.serialize(), latest.lastValidBlockHeight);
}

// Buys on a LaunchLab curve from one bundle wallet. `creator` is the coin's launch wallet.
export async function buy(conn, kp, { mint, sol, creator, programId, platformId }) {
  const cluster = await clusterOf(conn), lim = LIMITS[cluster];
  if (!(sol > 0) || sol > lim.each + 1e-9) throw new Error('A bundle wallet may buy at most ' + lim.each + ' SOL.');
  const program = new PublicKey(programId), platform = new PublicKey(platformId), mintKey = new PublicKey(mint);
  const raydium = await loadRaydium(conn, kp, cluster);
  const lamports = new BN(Math.round(sol * LAMPORTS_PER_SOL));
  const out = await raydium.launchpad.buyToken({ programId: program, mintA: mintKey, buyAmount: lamports, slippage: new BN(100), txVersion: TxVersion.V0 });
  return sendChecked(conn, kp, out, { cluster, program, platform, mint: mintKey, creator, lamports });
}

// Sells `rawAmount` (base units) of the coin back to the curve from one bundle wallet.
export async function sell(conn, kp, { mint, rawAmount, creator, programId, platformId }) {
  const cluster = await clusterOf(conn);
  const program = new PublicKey(programId), platform = new PublicKey(platformId), mintKey = new PublicKey(mint);
  const raydium = await loadRaydium(conn, kp, cluster);
  const out = await raydium.launchpad.sellToken({ programId: program, mintA: mintKey, sellAmount: new BN(rawAmount.toString()), txVersion: TxVersion.V0 });
  return sendChecked(conn, kp, out, { cluster, program, platform, mint: mintKey, creator, lamports: new BN(0) });
}

// Moves a wallet's whole token balance to the main wallet. Returns '' when it holds none.
export async function sendTokens(conn, kp, mint, to) {
  await clusterOf(conn);
  const mintKey = new PublicKey(mint), toKey = new PublicKey(to), tp = await tokenProgramOf(conn, mint);
  const decimals = (await getMint(conn, mintKey, 'confirmed', tp)).decimals;
  const from = getAssociatedTokenAddressSync(mintKey, kp.publicKey, false, tp), dest = getAssociatedTokenAddressSync(mintKey, toKey, false, tp);
  let amount = 0n;
  try { amount = BigInt((await conn.getTokenAccountBalance(from)).value.amount); } catch (e) { /* nothing to send */ }
  if (amount === 0n) return '';
  return sendLegacy(conn, new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, dest, toKey, mintKey, tp),
    createTransferCheckedInstruction(from, mintKey, dest, kp.publicKey, amount, decimals, [], tp)
  ), kp);
}

// Sends a bundle wallet's SOL to the main wallet. If its coin account is empty it is closed first so the rent comes back too.
export async function returnSol(conn, kp, to, mint) {
  await clusterOf(conn);
  const toKey = new PublicKey(to);
  if (mint) {
    try {
      const mintKey = new PublicKey(mint), tp = await tokenProgramOf(conn, mint), ata = getAssociatedTokenAddressSync(mintKey, kp.publicKey, false, tp);
      if (BigInt((await conn.getTokenAccountBalance(ata)).value.amount) === 0n)
        await sendLegacy(conn, new Transaction().add(createCloseAccountInstruction(ata, toKey, kp.publicKey, [], tp)), kp);
    } catch (e) { /* no coin account, or it still holds coins */ }
  }
  const lamports = (await conn.getBalance(kp.publicKey)) - FEE;
  if (lamports <= 0) return '';
  return sendLegacy(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: toKey, lamports })), kp);
}

// Share of the coin's supply held by the creator side: the bundle wallets plus the main wallet, in percent.
export async function creatorSidePct(conn, wallets, mint, mainWallet) {
  const mintKey = new PublicKey(mint), tp = await tokenProgramOf(conn, mint);
  const supply = Number((await conn.getTokenSupply(mintKey)).value.amount);
  if (!supply) return 0;
  let held = 0;
  for (const o of [...wallets.map((k) => k.publicKey), new PublicKey(mainWallet)]) {
    try { held += Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mintKey, o, false, tp))).value.amount); } catch (e) { /* no coin account */ }
  }
  return (held / supply) * 100;
}
