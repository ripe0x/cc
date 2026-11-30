import { foundry, mainnet } from "wagmi/chains";
import type { Address } from "viem";

const addr = (v?: string): Address | undefined =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined;

// NEXT_PUBLIC_CHAIN_ID=31337 selects the local anvil fork (foundry chain).
// Every other value selects mainnet.
export const isLocal = process.env.NEXT_PUBLIC_CHAIN_ID === "31337";

// Only local forks expose their RPC to the browser. Mainnet reads use the API.
export const rpcUrl = isLocal
  ? process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
  : "/api/rpc";

// The mock connector sends wallet requests to chain.rpcUrls.default. The injected
// wallet's "add network" prompt takes id, name, currency and rpc from this definition.
export const chain = isLocal
  ? { ...foundry, name: "anvil", rpcUrls: { default: { http: [rpcUrl] } } }
  : mainnet;

// Local only: the accounts of the deployment record the app can act as. anvil
// runs with --auto-impersonate, so it signs for them without a key.
export const localAccounts: { name: string; address: Address }[] = (() => {
  try {
    const rec = JSON.parse(process.env.NEXT_PUBLIC_LOCAL_ACCOUNTS ?? "{}") as Record<string, string>;
    return Object.entries(rec).flatMap(([name, a]) => (addr(a) ? [{ name, address: addr(a)! }] : []));
  } catch {
    return [];
  }
})();

// The Core. The controller, the coin and the balance module are read from it.
export const core = addr(process.env.NEXT_PUBLIC_CORE);

// Fixed collections (docs/INTEGRATION.md section 1, packages/engine/src/addresses.ts).
export { CREDITS as credits, STATEMENTS as statements } from "@cc/engine/addresses";

// Listing venues (docs/INDEXER.md section 9.1, owner decision 134): the CreditStrategy proxy, and the two adapters the
// Core allows for Core.buyListing (deployment record keys strategyAdapter, seaportAdapter).
export const strategy: Address = "0x8e607209899b5d12Bd3167a6CD0E8E11FEB053d6";
export const strategyAdapter = addr(process.env.NEXT_PUBLIC_STRATEGY_ADAPTER);
export const seaportAdapter = addr(process.env.NEXT_PUBLIC_SEAPORT_ADAPTER);
// First block of the browser scan of CreditStrategy events (chain mode); the proxy deploy block.
export const strategyStartBlock = BigInt(process.env.NEXT_PUBLIC_STRATEGY_START_BLOCK || 26037623);

// Optional deployment-record values checked against the Core's immutable pool
// settings before the CC market is exposed. Native ETH is currency0.
export const expectedPool = {
  hook: process.env.NEXT_PUBLIC_POOL_HOOK,
  fee: process.env.NEXT_PUBLIC_POOL_FEE,
  tickSpacing: process.env.NEXT_PUBLIC_POOL_TICK_SPACING,
};

// The protocol's Bars (decisions 301, 302, docs/INDEXER.md section 9.5a): the collection, the vault that minted them
// and the sale they move to (a CREATE2 address, fixed before its deploy).
export const bars: Address = "0x7d9EdeA03dD97361c3e21389B95bc327e22752aE";
export const barsVault: Address = "0x2A518DC6776788f4969c8131CF134a31DE3c0d11";
export const barsSale: Address = "0xf80315c93819906D961127c66CeC856d45eaC0c2";

// Chainlink ETH/USD feed (8 decimals).
export const ethUsdFeed: Address = "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419";

export const deployBlock = process.env.NEXT_PUBLIC_DEPLOY_BLOCK
  ? BigInt(process.env.NEXT_PUBLIC_DEPLOY_BLOCK)
  : undefined;

// The indexer (docs/INDEXER.md): history, lists and slow-moving state. Unset, the pages render live state only.
export const indexerUrl = (process.env.NEXT_PUBLIC_INDEXER_URL || "").replace(/\/+$/, "") || undefined;

// Credits composed into one statement (the length of Composed.ids).
export const STATEMENT_SIZE = 80;
// Score units in 100 points: a credit score is in ten-thousandths of a point, so the bid of a credit is
// ethRate * score / SCORE_PER_100_POINTS (Core.bidForScore).
export const SCORE_PER_100_POINTS = 1_000_000n;

// Every engine read and page needs the Core; without it the pages render "engine not deployed".
export const engineDeployed = Boolean(core);

export const wcProjectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "credits_engine";
