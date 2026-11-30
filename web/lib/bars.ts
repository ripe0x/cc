"use client";

// The protocol's Bars (decisions 301, 302). The indexer's `bar` rows give the ids, mint, sale and melt facts and the
// history (lib/indexer.ts); live reads give each Bar's owner and the BALANCE in its vault. Without the
// indexer the ids come from the vault's mint range and only Bars the protocol holds now are listed, and a Bar's page
// rebuilds the same row and history from the Bars, vault and sale logs (useBarChain).

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { parseAbi, parseAbiItem, zeroAddress, type Address, type Hex } from "viem";
import { bars, barsSale, barsVault, engineDeployed } from "./config";
import { useBarDetailIx, useBarRowsIx, useIxMode, type BarEvent, type BarRow } from "./indexer";
import type { ActivityKind } from "./indexer-schema";
import { MULTICALL3, useSnapshot } from "./live";
import type { BarState } from "./indexer-schema";

export type { BarState, BarEvent };

// ponytail: chain mode lists the vault's mint range (first mint #2942, deploy record expectation 2935..3034); a Bar
// minted or received outside it shows only with the indexer.
const CHAIN_IDS = Array.from({ length: 3034 - 2935 + 1 }, (_, i) => 2935 + i);

const barsAbi = parseAbi([
  "function ownerOf(uint256 id) view returns (address)",
  "function work(uint256 id) view returns ((address vault, uint96 amount, address minter, uint64 block, bool melted, uint256[4] ink))",
  "function balanceOf(address) view returns (uint256)",
]);

export const isHolder = (a?: string | null) => a != null && [barsVault, barsSale].some((h) => h.toLowerCase() === a.toLowerCase());

export interface BarLive {
  owner?: Address; // undefined: ownerOf reverted, the Bar is melted
  balance: bigint; // BALANCE now in the Bar's vault, base units
}

/** Owner and vault BALANCE of each id, polled every 60 s. */
function useBarsLive(ids: number[]) {
  const client = usePublicClient();
  const { data: snap } = useSnapshot();
  const token = snap?.balanceToken;
  return useQuery({
    queryKey: ["bars-live", token, ids.join(",")],
    enabled: Boolean(client && token && ids.length),
    refetchInterval: 60_000,
    queryFn: async (): Promise<Map<number, BarLive>> => {
      const b = { address: bars, abi: barsAbi } as const;
      const res = await client!.multicall({
        multicallAddress: MULTICALL3,
        contracts: ids.flatMap((id) => [
          { ...b, functionName: "ownerOf", args: [BigInt(id)] } as const,
          { ...b, functionName: "work", args: [BigInt(id)] } as const,
        ]),
      });
      const vaults = ids.map((_, i) => (res[2 * i + 1].status === "success" ? (res[2 * i + 1].result as { vault: Address }).vault : undefined));
      const held = await client!.multicall({
        multicallAddress: MULTICALL3,
        contracts: vaults.map((v) => ({ address: token!, abi: barsAbi, functionName: "balanceOf", args: [v ?? bars] }) as const),
      });
      return new Map(
        ids.map((id, i) => [
          id,
          {
            owner: res[2 * i].status === "success" ? (res[2 * i].result as Address) : undefined,
            balance: vaults[i] && held[i].status === "success" ? (held[i].result as bigint) : 0n,
          },
        ]),
      );
    },
  });
}

export interface BarItem {
  id: number;
  state: BarState;
  balance: bigint; // live for a Bar the protocol holds, else the minted amount
  owner?: string | null;
  row?: BarRow;
}

/** Every Bar the protocol minted or received, newest first, with its live state. */
export function useBarIndex(): { data: BarItem[]; loading: boolean } {
  const mode = useIxMode();
  const rows = useBarRowsIx();
  const ids = useMemo(() => (mode === "ix" ? (rows.data ?? []).map((r) => r.id) : mode === "chain" ? CHAIN_IDS : []), [mode, rows.data]);
  const live = useBarsLive(ids);
  const data = useMemo(() => {
    const byId = new Map((rows.data ?? []).map((r) => [r.id, r]));
    return ids
      .map((id): BarItem | undefined => {
        const l = live.data?.get(id);
        const row = mode === "ix" ? byId.get(id) : undefined;
        if (isHolder(l?.owner)) return { id, state: "held", balance: l!.balance, owner: l!.owner, row };
        if (!row) return undefined; // chain mode: a Bar the protocol does not hold now
        return { id, state: row.state === "held" ? (l?.owner ? "transferred" : "melted") : row.state, balance: row.balance, owner: l?.owner ?? row.owner, row };
      })
      .filter((x): x is BarItem => x !== undefined)
      .sort((a, b) => b.id - a.id);
  }, [ids, live.data, rows.data, mode]);
  return { data, loading: !engineDeployed ? false : mode === "checking" || (mode === "ix" && rows.data === undefined && !rows.isError) || (ids.length > 0 && live.data === undefined && !live.isError) };
}

/** One Bar: live owner and BALANCE, and with the indexer its row and history. */
// the vault's first block with code; no Bar touched the protocol before it
const BARS_START = 26450027n;
const CHUNK = 4_999n; // the RPC proxy serves getLogs spans under 5,000 blocks
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed id)");
const holderEvents = parseAbi(["event BarsSold(address indexed buyer, uint256[] ids, uint256 paid)", "event BarsTransferred(address indexed to, uint256[] ids)"]);

/** Chain mode: one Bar's row and history from its Transfers touching the vault or the sale and the holders' events,
 * classified like the indexer's handlers (indexer/src/bars.ts). null: no transfer touched a holder. */
function useBarChain(id: number, enabled: boolean) {
  const client = usePublicClient();
  return useQuery({
    queryKey: ["bar-chain", id],
    enabled: enabled && Boolean(client),
    staleTime: 60_000,
    queryFn: async (): Promise<{ row: BarRow; events: BarEvent[] } | null> => {
      const head = await client!.getBlockNumber();
      const ranges: [bigint, bigint][] = [];
      for (let f = BARS_START; f <= head; f += CHUNK + 1n) ranges.push([f, f + CHUNK > head ? head : f + CHUNK]);
      const transfers = [];
      const holder = [];
      for (let i = 0; i < ranges.length; i += 4) {
        const part = await Promise.all(
          ranges.slice(i, i + 4).map(([fromBlock, toBlock]) =>
            Promise.all([
              client!.getLogs({ address: bars, event: transferEvent, args: { id: BigInt(id) }, fromBlock, toBlock }),
              client!.getLogs({ address: [barsVault, barsSale], events: holderEvents, fromBlock, toBlock }),
            ]),
          ),
        );
        for (const [t, h] of part) transfers.push(...t), holder.push(...h);
      }
      const mine = transfers.filter((l) => isHolder(l.args.from) || isHolder(l.args.to));
      if (mine.length === 0) return null;
      const work = await client!.readContract({ address: bars, abi: barsAbi, functionName: "work", args: [BigInt(id)] });
      const mint = mine.find((l) => l.args.from === zeroAddress);
      const mintBlock = mint?.blockNumber ?? work.block;
      const mintedAt = Number((await client!.getBlock({ blockNumber: mintBlock })).timestamp);
      const row: BarRow = { id, state: "held", owner: null, balance: work.amount, mintedAt, mintTx: mint?.transactionHash ?? null, buyer: null };
      const events: BarEvent[] = [];
      const push = (l: { blockNumber: bigint; transactionHash: Hex }, kind: ActivityKind, rest: Partial<BarEvent> = {}) =>
        events.push({ kind, account: null, block: l.blockNumber, tx: l.transactionHash, ...rest });
      for (const l of mine) {
        const { from, to } = l.args as { from: Address; to: Address };
        if (from === zeroAddress) push(l, "bar_minted", { account: work.minter, amount: work.amount });
        else if (isHolder(to)) push(l, "bar_moved", { account: isHolder(from) || row.owner ? to : from });
        else if (to === zeroAddress) {
          push(l, "bar_melted", { amount: work.amount });
          Object.assign(row, { state: "melted", owner: null });
        } else {
          const same = holder.filter((h) => h.transactionHash === l.transactionHash && (h.args.ids ?? []).includes(BigInt(id)));
          const sold = same.find((h) => h.eventName === "BarsSold");
          if (sold && sold.eventName === "BarsSold") {
            const n = sold.args.ids!.length;
            push(l, "bar_sold", { account: sold.args.buyer!, amount: sold.args.paid, amount2: BigInt(n) });
            Object.assign(row, { state: "sold", buyer: sold.args.buyer, salePrice: n === 1 ? sold.args.paid : undefined, saleTotal: sold.args.paid, saleCount: n });
          } else {
            push(l, "bar_transferred", { account: to });
            row.state = "transferred";
          }
          row.owner = to;
          continue;
        }
        if (isHolder(to)) Object.assign(row, { state: "held", owner: to });
      }
      return { row, events: events.reverse() };
    },
  });
}

export function useBarView(id: number) {
  const mode = useIxMode();
  const ix = useBarDetailIx(id);
  const chain = useBarChain(id, mode === "chain");
  const detail = mode === "ix" ? ix : chain;
  const live = useBarsLive([id]);
  const l = live.data?.get(id);
  const row = detail.data?.row;
  const held = isHolder(l?.owner);
  return {
    live: l,
    row,
    events: detail.data?.events,
    held,
    known: held || Boolean(row),
    pending: mode === "checking" || live.data === undefined || (detail.data === undefined && !detail.isError),
    historyDown: mode === "chain" && chain.isError,
  };
}
