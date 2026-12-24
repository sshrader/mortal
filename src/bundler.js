// Bundle-wallet module, ported from sshrader/solbund (lib/launchlab/bundle.ts). DEVNET ONLY: every entry point checks the
// network's genesis hash and refuses anything else. To reuse it elsewhere, take this file and vaults.js.
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import { DEV_API_URLS, Raydium, TxVersion } from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { vaultPair, withUpgradedVaults } from './vaults.js';
import { sendAndPoll } from './common.js';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const MAX_WALLETS = 3;
export const MAX_TOTAL_SOL = 2;
const FEE = 5000;

async function devnetOnly(conn) {
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error('The bundler only runs on devnet.');
}

export const newWallets = (n) => Array.from({ length: Math.max(1, Math.min(MAX_WALLETS, Math.floor(n) || 1)) }, () => Keypair.generate());

async function sendLegacy(conn, tx, payer) {
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = latest.blockhash;
  tx.sign(payer);
  return sendAndPoll(conn, tx.serialize(), latest.lastValidBlockHeight);
}

// One approval in the main wallet sends SOL to every bundle wallet.
export async function fundWallets(conn, wallet, user, wallets, solEach) {
  await devnetOnly(conn);
  if (!(solEach > 0) || wallets.length > MAX_WALLETS || solEach * wallets.length > MAX_TOTAL_SOL) throw new Error('At most ' + MAX_WALLETS + ' wallets and ' + MAX_TOTAL_SOL + ' SOL in total.');
  const from = new PublicKey(user), latest = await conn.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: from, recentBlockhash: latest.blockhash });
  for (const w of wallets) tx.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: w.publicKey, lamports: Math.round(solEach * LAMPORTS_PER_SOL) }));
  const signed = await wallet.signTransaction(tx);
  return sendAndPoll(conn, signed.serialize(), latest.lastValidBlockHeight);
}

// Buys on a LaunchLab curve from one bundle wallet. `creator` is the coin's launch wallet.
export async function buy(conn, kp, { mint, sol, creator, programId, platformId }) {
  await devnetOnly(conn);
  const program = new PublicKey(programId);
  const raydium = await Raydium.load({ connection: conn, owner: kp, cluster: 'devnet', urlConfigs: DEV_API_URLS, disableFeatureCheck: true, disableLoadToken: true, blockhashCommitment: 'confirmed' });
  const out = await raydium.launchpad.buyToken({ programId: program, mintA: new PublicKey(mint), buyAmount: new BN(Math.round(sol * LAMPORTS_PER_SOL)), slippage: new BN(100), txVersion: TxVersion.V0 });
  let tx = out.transaction || (out.transactions && out.transactions[0]);
  if (!tx) throw new Error('The SDK did not return a transaction.');
  const simulate = (t) => conn.simulateTransaction(t, { sigVerify: false, replaceRecentBlockhash: true });
  let sim = await simulate(tx);
  if (sim.value.err && /"Custom":6002/.test(JSON.stringify(sim.value.err))) {
    tx = await withUpgradedVaults(conn, tx, program, [vaultPair.platform(program, new PublicKey(platformId), NATIVE_MINT), vaultPair.creator(program, new PublicKey(creator), NATIVE_MINT)]);
    sim = await simulate(tx);
  }
  if (sim.value.err) throw new Error('The network rejected it: ' + JSON.stringify(sim.value.err) + ' ' + (sim.value.logs || []).slice(-3).join(' | '));
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.message.recentBlockhash = latest.blockhash;
  tx.sign([kp, ...(out.signers || [])]);
  return sendAndPoll(conn, tx.serialize(), latest.lastValidBlockHeight);
}

// Sends a bundle wallet's SOL back to the main wallet. Its coins stay where they are.
export async function returnSol(conn, kp, to) {
  await devnetOnly(conn);
  const lamports = (await conn.getBalance(kp.publicKey)) - FEE;
  if (lamports <= 0) return '';
  return sendLegacy(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: new PublicKey(to), lamports })), kp);
}
