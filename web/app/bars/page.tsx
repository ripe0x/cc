"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BarCard, StateMark } from "@/components/Cards";
import { BarTile } from "@/components/Tiles";
import { PageHead } from "@/components/Shell";
import { NotDeployed } from "@/components/NotDeployed";
import { EmptyNote, Sk, SkCard } from "@/components/Skeleton";
import { engineDeployed } from "@/lib/config";
import { useBarIndex, type BarItem } from "@/lib/bars";
import { useIxMode } from "@/lib/indexer";
import { useNow } from "@/lib/live";
import { BALANCE_SYMBOL, agoLabel, eth, tokens } from "@/lib/format";

type View = "grid" | "table";
type Sort = "newest" | "balance";

// The Bars the protocol minted (decision 301), all on one page. Held: in the vault or the Bars sale. Sold, melted and
// transferred: the indexer's bar rows.
export default function BarsPage() {
  const { data, loading } = useBarIndex();
  const mode = useIxMode();
  const [view, setView] = useState<View>("grid");
  const [sort, setSort] = useState<Sort>("newest");

  const items = useMemo(() => (sort === "balance" ? [...data].sort((a, b) => Number(b.balance - a.balance) || b.id - a.id) : data), [data, sort]);
  if (!engineDeployed) return <NotDeployed />;

  const held = items.filter((i) => i.state === "held");
  const rest = items.filter((i) => i.state !== "held");
  const heldBalance = held.reduce((a, i) => a + i.balance, 0n);
  const count = (s: BarItem["state"]) => items.filter((i) => i.state === s).length;
  const soldFor = (i: BarItem) => (i.state === "sold" ? i.row?.salePrice : undefined);

  const meta = loading
    ? undefined
    : [
        `${held.length} held`,
        `${tokens(heldBalance)} ${BALANCE_SYMBOL}`,
        count("sold") > 0 && `${count("sold")} sold`,
        count("melted") > 0 && `${count("melted")} melted`,
        count("transferred") > 0 && `${count("transferred")} transferred`,
        mode === "chain" && "history unavailable",
      ]
        .filter(Boolean)
        .join(" · ");
  const skCards = (n: number) => Array.from({ length: n }, (_, i) => <SkCard key={i} rows={2} />);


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
              {loading ? (
                <div className="cgrid">{skCards(12)}</div>
              ) : held.length === 0 ? (
                <EmptyNote>the protocol holds no Bars.</EmptyNote>
              ) : (
                <div className="cgrid">
                  {held.map((i) => (
                    <BarCard key={i.id} id={i.id} state={i.state} balance={i.balance} eth={soldFor(i)} />
                  ))}
                </div>
              )}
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
                    <BarCard key={i.id} id={i.id} state={i.state} balance={i.balance} eth={soldFor(i)} />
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
                <span className="num">sold ETH</span>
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
                : items.map((i) => <Row key={i.id} i={i} wei={soldFor(i)} />)}
              {!loading && items.length === 0 && <EmptyNote>the protocol holds no Bars.</EmptyNote>}
            </div>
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
