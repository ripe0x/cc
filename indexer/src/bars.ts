import { ponder } from "ponder:registry";
import { zeroAddress, type Hex } from "viem";

import { barsAbi, MULTICALL3 } from "../abis/external";
import { BARS } from "../ponder.config";
import { activity, bar } from "../ponder.schema";
import { idOf, lc, posOf, record, type At, type Ctx } from "./shared";

// The protocol's Bars (decisions 301, 302). Transfers into or out of the vault and the sale drive the `bar` row; the
// sale's BarsSold and both holders' BarsTransferred name a sale's price and an owner's transfer out, which a bare
// Transfer cannot tell apart. In one transaction the Transfers come before those events.

const held = (a: Hex) => a === BARS.vault || a === BARS.sale;

type BarActivity = Pick<typeof activity.$inferInsert, "kind"> & Partial<Pick<typeof activity.$inferInsert, "account" | "amount" | "amount2">>;

/** One activity row per Bar; an event naming several Bars writes one row each, so the id carries the Bar id. */
async function actBar(ctx: Ctx, e: At, id: bigint, row: BarActivity) {
  await ctx.db.insert(activity).values({ id: `${idOf(e)}:${id}`, barId: id, ...row, ...posOf(e) }).onConflictDoNothing();
}

/** The Bar's own facts, read at the event's block: its BALANCE, its vault, its mint block and its token URI. */
async function readBar(ctx: Ctx, id: bigint) {
  const b = { address: BARS.token, abi: barsAbi } as const;
  const [work, uri] = await ctx.client.multicall({
    multicallAddress: MULTICALL3,
    allowFailure: true,
    contracts: [
      { ...b, functionName: "work", args: [id] },
      { ...b, functionName: "tokenURI", args: [id] },
    ],
  });
  if (work.status !== "success") throw new Error(`Bars.work(${id}) failed: ${String(work.error)}`);
  return { work: work.result, tokenUri: uri.status === "success" ? uri.result : null };
}

type TransferEvent = At & { args: { from: Hex; to: Hex; id: bigint }; log: { logIndex: number; address: Hex } };

// Bars passes transfers into a holder, BarsOut transfers out of one; a move between the holders matches both and is
// handled once, by BarsOut.
ponder.on("Bars:Transfer", async ({ event, context }) => {
  if (!held(lc(event.args.from))) await onTransfer(context, event);
});
ponder.on("BarsOut:Transfer", async ({ event, context }) => onTransfer(context, event));

async function onTransfer(context: Ctx, event: TransferEvent) {
  await record(context, event, "bars", "Transfer");
  const { id } = event.args;
  const from = lc(event.args.from);
  const to = lc(event.args.to);
  const ts = event.block.timestamp;
  const arrivedAt = to === BARS.sale ? ts : null;

  let row = await context.db.find(bar, { id });
  if (!row) {
    // the filter passes only transfers touching a holder, so a Bar without a row is arriving at one
    if (!held(to)) return;
    const { work, tokenUri } = await readBar(context, id);
    const minted = from === zeroAddress;
    const mintedAt = minted ? ts : (await context.client.getBlock({ blockNumber: work.block })).timestamp;
    row = await context.db.insert(bar).values({
      id,
      state: "held",
      owner: to,
      balance: work.amount,
      vault: lc(work.vault),
      mintedAt,
      mintedBlock: minted ? event.block.number : work.block,
      mintTx: minted ? event.transaction.hash : null,
      arrivedAt,
      tokenUri,
    });
    if (minted) await actBar(context, event, id, { kind: "bar_minted", account: lc(work.minter), amount: work.amount });
    else await actBar(context, event, id, { kind: "bar_moved", account: from });
    return;
  }

  if (held(to)) {
    // between the holders, a Bar's return to one, or the sale to itself (the owner restarting its price fall)
    await context.db.update(bar, { id }).set({ state: "held", owner: to, arrivedAt, endedAt: null, endTx: null });
    await actBar(context, event, id, { kind: "bar_moved", account: to });
  } else if (to === zeroAddress) {
    await context.db.update(bar, { id }).set({ state: "melted", owner: null, arrivedAt: null, endedAt: ts, endTx: event.transaction.hash });
    await actBar(context, event, id, { kind: "bar_melted", amount: row.balance });
  } else {
    // out of the protocol: BarsSold or BarsTransferred later in this transaction names which
    await context.db.update(bar, { id }).set({ state: "transferred", owner: to, arrivedAt: null, endedAt: ts, endTx: event.transaction.hash });
  }
}

ponder.on("BarsSale:BarsSold", async ({ event, context }) => {
  await record(context, event, "barsSale", "BarsSold");
  const { ids, paid } = event.args;
  const buyer = lc(event.args.buyer);
  const salePrice = ids.length === 1 ? paid : null;
  for (const id of ids) {
    if (!(await context.db.find(bar, { id }))) continue;
    await context.db.update(bar, { id }).set({ state: "sold", owner: buyer, buyer, salePrice, saleTotal: paid, saleCount: ids.length });
    await actBar(context, event, id, { kind: "bar_sold", account: buyer, amount: paid, amount2: BigInt(ids.length) });
  }
});

async function transferredOut(ctx: Ctx, e: At, to: Hex, ids: readonly bigint[]) {
  if (held(to)) return; // a move between the holders is the Transfer's bar_moved
  for (const id of ids) if (await ctx.db.find(bar, { id })) await actBar(ctx, e, id, { kind: "bar_transferred", account: to });
}

ponder.on("BarsVault:BarsTransferred", async ({ event, context }) => {
  await record(context, event, "barsVault", "BarsTransferred");
  await transferredOut(context, event, lc(event.args.to), event.args.ids);
});

ponder.on("BarsSale:BarsTransferred", async ({ event, context }) => {
  await record(context, event, "barsSale", "BarsTransferred");
  await transferredOut(context, event, lc(event.args.to), event.args.ids);
});
