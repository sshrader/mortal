// Bundle-wallet module, ported from sshrader/solbund (lib/launchlab/bundle.ts and guard.ts). It runs on devnet, and on mainnet when the
// server has BUNDLER_MAINNET=true. The network is read from the connection's genesis hash, never from a setting the page could change,
// and the limits below apply per network. Every buy is checked by guard.js before it is signed. To reuse it elsewhere, take this
// file, guard.js's checkBuyTx and vaults.js.
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { NATIVE_MINT, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { DEV_API_URLS, Raydium, TxVersion } from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { vaultPair, withUpgradedVaults } from './vaults.js';
import { checkBuyTx } from './guard.js';
import { sendAndPoll } from './common.js';

const GENESIS = { devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d' };
// Limits per network. On mainnet: 3 wallets, 0.3 SOL each, 0.9 SOL in total.
export const LIMITS = {
  devnet: { wallets: 3, each: 2, total: 2 },
  mainnet: { wallets: 3, each: 0.3, total: 0.9 }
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

export const newWallets = (n) => Array.from({ length: Math.max(1, Math.min(MAX_WALLETS, Math.floor(n) || 1)) }, () => Keypair.generate());

async function sendLegacy(conn, tx, payer) {
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = latest.blockhash;
  tx.sign(payer);
  return sendAndPoll(conn, tx.serialize(), latest.lastValidBlockHeight);
}

// SOL and coin balances of the bundle wallets, for the page to show. `mint` can be empty before a coin is chosen.
export async function balances(conn, wallets, mint) {
  const mintKey = mint ? new PublicKey(mint) : null;
  return Promise.all(wallets.map(async (kp) => {
    const sol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
    let tokens = 0;
    if (mintKey) {
      try { tokens = Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mintKey, kp.publicKey))).value.uiAmount || 0); } catch (e) { /* no token account yet */ }
    }
    return { address: kp.publicKey.toBase58(), sol, tokens };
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

// Buys on a LaunchLab curve from one bundle wallet. `creator` is the coin's launch wallet.
export async function buy(conn, kp, { mint, sol, creator, programId, platformId }) {
  const cluster = await clusterOf(conn), lim = LIMITS[cluster];
  if (!(sol > 0) || sol > lim.each + 1e-9) throw new Error('A bundle wallet may buy at most ' + lim.each + ' SOL.');
  const program = new PublicKey(programId), platform = new PublicKey(platformId), mintKey = new PublicKey(mint);
  const raydium = await Raydium.load({ connection: conn, owner: kp, cluster, ...(cluster === 'devnet' ? { urlConfigs: DEV_API_URLS } : {}), disableFeatureCheck: true, disableLoadToken: true, blockhashCommitment: 'confirmed' });
  const lamports = new BN(Math.round(sol * LAMPORTS_PER_SOL));
  const out = await raydium.launchpad.buyToken({ programId: program, mintA: mintKey, buyAmount: lamports, slippage: new BN(100), txVersion: TxVersion.V0 });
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
  await checkBuyTx(conn, tx, { wallet: kp.publicKey, mint: mintKey, program, platform, lamports });
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.message.recentBlockhash = latest.blockhash;
  tx.sign([kp, ...(out.signers || [])]);
  return sendAndPoll(conn, tx.serialize(), latest.lastValidBlockHeight);
}

// Sends a bundle wallet's SOL back to the main wallet. Its coins stay where they are.
export async function returnSol(conn, kp, to) {
  await clusterOf(conn);
  const lamports = (await conn.getBalance(kp.publicKey)) - FEE;
  if (lamports <= 0) return '';
  return sendLegacy(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: new PublicKey(to), lamports })), kp);
}
