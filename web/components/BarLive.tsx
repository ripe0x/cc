"use client";

import type { ReactNode } from "react";
import { BarTile } from "./Tiles";
import { Addr } from "./Addr";
import { Breadcrumb } from "./Shell";
import { Fact, HeroArt, HistLine, SkFacts, SkHistory, type Ink } from "./Detail";
import { Sk } from "./Skeleton";
import { NotDeployed } from "./NotDeployed";
import { bars, barsSale, barsVault, engineDeployed } from "@/lib/config";
import { barValue, isHolder, useBarIndex, useBarView, type BarEvent, type BarState } from "@/lib/bars";
import { useTokenMeta } from "@/lib/art";
import { useIxMode } from "@/lib/indexer";
import { useNow, useSnapshot } from "@/lib/live";
import { BALANCE_SYMBOL, agoLabel, eth, tokens } from "@/lib/format";

const same = (a?: string | null, b?: string) => a != null && b != null && a.toLowerCase() === b.toLowerCase();
const holderName = (a: string): ReactNode => (same(a, barsVault) ? "Bars vault" : same(a, barsSale) ? "Bars sale" : <Addr address={a} />);
const openSea = (id: number) => `https://opensea.io/item/ethereum/${bars}/${id}`;

// Bar detail. The owner and the BALANCE in the Bar's vault are live reads; the mint, moves, sale and melt come from
// the indexer's bar row and activity.
export function LiveBar({ id }: { id: number }) {
  const { data: snap } = useSnapshot();
  const { live, row, events, held, known, pending } = useBarView(id);
  const { data: index } = useBarIndex();
  const { data: meta, isPending: metaPending } = useTokenMeta("bar", id);
  const mode = useIxMode();
  const now = useNow();
  if (!engineDeployed) return <NotDeployed />;

  const ids = index.map((b) => b.id);
  const at = ids.indexOf(id);
  const prevHref = at > 0 ? `/bars/${ids[at - 1]}` : undefined;
  const nextHref = at >= 0 && at < ids.length - 1 ? `/bars/${ids[at + 1]}` : undefined;

  const state: BarState | undefined = held ? "held" : row ? (row.state === "held" ? (live?.owner ? "transferred" : "melted") : row.state) : undefined;
  const balance = held ? live!.balance : row?.balance;
  const value = held && balance != null ? barValue(balance, snap) : undefined;
  const loading = !known && pending;
  const ink: Ink = state === "held" ? "y" : state === "melted" ? "c" : "k";
  const owner = live?.owner ?? row?.owner;

  return (
    <div className="detail-page">
      <Breadcrumb parent="bars" parentHref="/bars" id={id} prevHref={prevHref} nextHref={nextHref} />

      <div className="detail-split">
        <div className="detail-col">
          <div className="detail-body">
            <HeroArt tile={<BarTile id={id} />} image={meta?.image} file={`bar-${id}.svg`} address={bars} loading={metaPending} />

            <div className="detail-right">
              <div className="label">bar</div>
              <h1 className="detail-id">{id}</h1>

              {!known && !pending && <p className="side-copy fx-in">no record of this Bar on the protocol.</p>}
              {loading && <SkFacts keys={[BALANCE_SYMBOL, "value", "minted", "holder", "OpenSea"]} />}
              {loading && <SkHistory n={2} />}
              {known && (
                <dl className="dfacts fx-in">
                  <Fact k={BALANCE_SYMBOL} v={balance != null ? tokens(balance) : "—"} />
                  {held && <Fact k="value" v={value != null ? `${eth(value)} ETH` : "—"} />}
                  <Fact k="minted" v={row ? agoLabel(now - row.mintedAt) : "—"} />
                  <Fact k="holder" v={owner ? holderName(owner) : state === "melted" ? "melted" : "—"} />
                  <Fact
                    k="OpenSea"
                    v={
                      <a href={openSea(id)} target="_blank" rel="noreferrer">
                        Bar #{id} ↗
                      </a>
                    }
                  />
                </dl>
              )}

              {known && (events || held) && <History held={held} value={value} events={events ?? []} />}
              {mode === "chain" && <p className="muted ix-down">history unavailable</p>}
            </div>
          </div>
        </div>

        <aside className={`side ink-${ink}`}>
          {loading ? (
            <section className="side-sec" aria-busy="true">
              <div className="label">status</div>
              <div className="status-line">
                <Sk w="10ch" />
              </div>
            </section>
          ) : (
            <>
              <section className="side-sec">
                <div className="label">status</div>
                <div className="status-line">
                  <span className={`mark ${ink === "k" ? "divider" : ink}`} />
                  {state === "held" ? "held by the protocol" : state ?? "unknown"}
                </div>
                {state === "sold" && row?.buyer && (
                  <p className="side-copy">
                    bought by <Addr address={row.buyer} />.
                  </p>
                )}
              </section>
              {known && (
                <section className="side-sec">
                  {balance != null && <Kv k={BALANCE_SYMBOL} v={tokens(balance)} />}
                  {value != null && <Kv k="value" v={`${eth(value)} ETH`} />}
                  {row?.salePrice != null && <Kv k="sold for" v={`${eth(row.salePrice)} ETH`} />}
                  {row?.salePrice == null && row?.saleTotal != null && <Kv k="sold in a batch" v={`${row.saleCount} Bars · ${eth(row.saleTotal)} ETH`} />}
                </section>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

// History, newest first: held now, then the logged steps.
function History({ held, value, events }: { held: boolean; value?: bigint; events: BarEvent[] }) {
  return (
    <section className="dhist">
      <div className="label">history</div>
      <div className="dhist-rows">
        {held && <HistLine mark="y" text="held by the protocol" value={value != null ? `${eth(value)} ETH` : "—"} when="now" />}
        {events.map((e) => (
          <EventLine key={`${e.tx}:${e.kind}`} e={e} />
        ))}
      </div>
    </section>
  );
}

function EventLine({ e }: { e: BarEvent }) {
  const bal = e.amount != null ? `${tokens(e.amount)} ${BALANCE_SYMBOL}` : "—";
  const to = e.account ? holderName(e.account) : "—";
  switch (e.kind) {
    case "bar_minted":
      return <HistLine mark="y" ts={e.ts} text={<>minted by {to}</>} value={bal} />;
    case "bar_moved":
      return <HistLine mark="hollow" ts={e.ts} text={isHolder(e.account) ? <>moved to {to}</> : <>received from {to}</>} value="—" />;
    case "bar_sold":
      return (
        <HistLine
          mark="hollow"
          ts={e.ts}
          text={<>sold to {to}</>}
          value={e.amount2 != null && e.amount2 > 1n ? `${eth(e.amount ?? 0n)} ETH · ${e.amount2} Bars` : `${eth(e.amount ?? 0n)} ETH`}
        />
      );
    case "bar_melted":
      return <HistLine mark="c" ts={e.ts} text="melted" value={bal} />;
    case "bar_transferred":
      return <HistLine mark="hollow" ts={e.ts} text={<>transferred to {to}</>} value="—" />;
    default:
      return null;
  }
}

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div className="kv">
      <span className="muted">{k}</span>
      <span>{v}</span>
    </div>
  );
}
