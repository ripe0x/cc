"use client";

// The protocol's Bars (decisions 301, 302). The indexer's `bar` rows give the ids, mint, sale and melt facts and the
// history (lib/indexer.ts); live reads give each Bar's owner and the BALANCE in its vault, and the snapshot's
// protected price values that BALANCE: max(referencePrice, spot), the price the Bars sale asks against. Without the
// indexer the ids come from the vault's mint range and only Bars the protocol holds now are listed.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { parseAbi, type Address } from "viem";
import { bars, barsSale, barsVault, engineDeployed } from "./config";
import { useBarDetailIx, useBarRowsIx, useIxMode, type BarEvent, type BarRow } from "./indexer";
import { MULTICALL3, useSnapshot, type Snapshot } from "./live";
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

/** ETH value of `balance` base units at the controller's protected price, max(reference, spot); undefined unpriced. */
export function barValue(balance: bigint, snap?: Snapshot): bigint | undefined {
  const ref = snap?.value.referencePrice;
  if (!ref) return undefined;
  const spot = snap.value.spot ?? 0n;
  return (balance * (spot > ref ? spot : ref)) / 10n ** 18n;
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
export function useBarView(id: number) {
  const mode = useIxMode();
  const detail = useBarDetailIx(id);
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
    pending: mode === "checking" || live.data === undefined || (mode === "ix" && detail.data === undefined && !detail.isError),
  };
}
