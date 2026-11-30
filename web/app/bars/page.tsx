"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BarCard, StateMark } from "@/components/Cards";
import { BarTile } from "@/components/Tiles";
import { PageHead } from "@/components/Shell";
import { NotDeployed } from "@/components/NotDeployed";
import { EmptyNote, Sk, SkCard } from "@/components/Skeleton";
import { engineDeployed } from "@/lib/config";
import { barValue, useBarIndex, type BarItem } from "@/lib/bars";
import { useIxMode } from "@/lib/indexer";
import { useNow, useSnapshot } from "@/lib/live";
import { BALANCE_SYMBOL, agoLabel, eth, tokens } from "@/lib/format";

const PAGE = 24;
type View = "grid" | "table";
type Sort = "newest" | "balance";

// The Bars the protocol minted (decision 301). Held: in the vault or the Bars sale, valued at the controller's
// protected price. Sold, melted and transferred: the indexer's bar rows.
export default function BarsPage() {
  const { data: snap } = useSnapshot();
  const { data, loading } = useBarIndex();
  const mode = useIxMode();
  const [view, setView] = useState<View>("grid");
  const [sort, setSort] = useState<Sort>("newest");
  const [shown, setShown] = useState(PAGE);

  const items = useMemo(() => (sort === "balance" ? [...data].sort((a, b) => Number(b.balance - a.balance) || b.id - a.id) : data), [data, sort]);
  if (!engineDeployed) return <NotDeployed />;

  const held = items.filter((i) => i.state === "held");
  const rest = items.filter((i) => i.state !== "held");
  const heldBalance = held.reduce((a, i) => a + i.balance, 0n);
  const heldValue = barValue(heldBalance, snap);
  const count = (s: BarItem["state"]) => items.filter((i) => i.state === s).length;
  const ethOf = (i: BarItem) => (i.state === "held" ? barValue(i.balance, snap) : i.state === "sold" ? i.row?.salePrice : undefined);

  const meta = loading
    ? undefined
    : [
        `${held.length} held`,
        `${tokens(heldBalance)} ${BALANCE_SYMBOL}`,
        heldValue != null && `${eth(heldValue)} ETH`,
        count("sold") > 0 && `${count("sold")} sold`,
        count("melted") > 0 && `${count("melted")} melted`,
        count("transferred") > 0 && `${count("transferred")} transferred`,
        mode === "chain" && "history unavailable",
      ]
        .filter(Boolean)
        .join(" · ");
  const skCards = (n: number) => Array.from({ length: n }, (_, i) => <SkCard key={i} rows={2} />);

  const more = (total: number) =>
    total > 0 && (
      <div className="more-row">
        <span className="muted">
          showing {Math.min(shown, total)} of {total}
        </span>
        {shown < total && (
          <button className="linkbtn" onClick={() => setShown((n) => n + PAGE)}>
            load more
          </button>
        )}
      </div>
    );

  return (
    <div>
      <PageHead title="bars" ink="c" meta={meta} metaW="44ch">
        <div className="seg" role="group" aria-label="view">
          {(["grid", "table"] as View[]).map((v) => (
            <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
              {v}
            </button>
          ))}
        </div>
        <label className="sort">
          sort:{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="newest">newest</option>
            <option value="balance">{BALANCE_SYMBOL}</option>
          </select>
        </label>
      </PageHead>

      <div className="split-pad">
        {view === "grid" ? (
          <>
            <section className="sect">
              <div className="sect-head">
                <b>held by the protocol</b>
                <span className="caption">{loading ? <Sk w="24ch" /> : `${tokens(heldBalance)} ${BALANCE_SYMBOL}${heldValue != null ? ` · ${eth(heldValue)} ETH` : ""}`}</span>
              </div>
              {loading ? (
                <div className="cgrid">{skCards(12)}</div>
              ) : held.length === 0 ? (
                <EmptyNote>the protocol holds no Bars.</EmptyNote>
              ) : (
                <div className="cgrid">
                  {held.slice(0, shown).map((i) => (
                    <BarCard key={i.id} id={i.id} state={i.state} balance={i.balance} eth={ethOf(i)} />
                  ))}
                </div>
              )}
              {!loading && more(held.length)}
            </section>
            {!loading && rest.length > 0 && (
              <section className="sect">
                <div className="sect-head">
                  <b>sold &amp; melted</b>
                  <span className="caption">
                    {count("sold")} sold · {count("melted")} melted{count("transferred") > 0 && ` · ${count("transferred")} transferred`}
                  </span>
                </div>
                <div className="cgrid">
                  {rest.map((i) => (
                    <BarCard key={i.id} id={i.id} state={i.state} balance={i.balance} eth={ethOf(i)} />
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            <div className="stable">
              <div className="stable-row stable-head label">
                <span />
                <span>bar</span>
                <span className="num hide-xs">{BALANCE_SYMBOL}</span>
                <span className="hide-sm" />
                <span className="num">ETH</span>
                <span className="num hide-sm" />
                <span>state</span>
                <span className="num hide-sm">minted</span>
              </div>
              {loading
                ? Array.from({ length: 8 }, (_, i) => (
                    <div key={i} className="stable-row" aria-hidden>
                      <Sk block w="40px" h="40px" />
                      <Sk w="12ch" />
                      <Sk w="6ch" className="hide-xs" />
                      <span className="hide-sm" />
                      <Sk w="7ch" />
                      <span className="hide-sm" />
                      <Sk w="8ch" />
                      <Sk w="6ch" className="hide-sm" />
                    </div>
                  ))
                : items.slice(0, shown).map((i) => <Row key={i.id} i={i} wei={ethOf(i)} />)}
              {!loading && items.length === 0 && <EmptyNote>the protocol holds no Bars.</EmptyNote>}
            </div>
            {!loading && more(items.length)}
          </>
        )}
      </div>
    </div>
  );
}

function Row({ i, wei }: { i: BarItem; wei?: bigint }) {
  const now = useNow(15000);
  return (
    <div className="stable-row">
      <span className="stable-art">
        <BarTile id={i.id} />
      </span>
      <Link href={`/bars/${i.id}`}>Bar #{i.id}</Link>
      <span className="num muted hide-xs">{tokens(i.balance)}</span>
      <span className="hide-sm" />
      <span className="num stable-price">{wei != null ? eth(wei) : "—"}</span>
      <span className="num hide-sm" />
      <StateMark state={i.state} />
      <span className="num muted hide-sm" suppressHydrationWarning>
        {i.row ? agoLabel(now - i.row.mintedAt) : ""}
      </span>
    </div>
  );
}
