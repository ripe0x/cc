"use client";

import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { parseAbi, type Address } from "viem";
import { ArtFrame } from "./Shell";
import { Sk } from "./Skeleton";
import { core } from "@/lib/config";
import { MULTICALL3 } from "@/lib/live";
import { BALANCE_SYMBOL, eth, tokens } from "@/lib/format";

// The Bars the protocol holds (decisions 301 and 302): the vault until the owner's BarsSale script moves them, the sale
// contract after. Both are read and every Bar either owns is shown. Bar ids bought by the vault fall in FIRST..LAST;
// ownerOf reverts for a melted Bar, so the ownership reads tolerate failure.
const BARS: Address = "0x7d9EdeA03dD97361c3e21389B95bc327e22752aE";
const HOLDERS: Address[] = ["0xf80315c93819906D961127c66CeC856d45eaC0c2", "0x2A518DC6776788f4969c8131CF134a31DE3c0d11"];
const FIRST = 2935;
const LAST = 3034;

const barsAbi = parseAbi([
  "function ownerOf(uint256 id) view returns (address)",
  "function tokenURI(uint256 id) view returns (string)",
  "function work(uint256 id) view returns ((address vault, uint96 amount, address minter, uint64 block, bool melted, uint256[4] ink))",
]);
const priceAbi = parseAbi([
  "function controller() view returns (address)",
  "function balanceToken() view returns (address)",
  "function referencePrice() view returns (uint256)",
  "function spotPrice() view returns (uint256 spot, bool ok)",
  "function balanceOf(address) view returns (uint256)",
]);

interface Bar {
  id: number;
  image?: string;
}

// the image of an on-chain data:application/json;base64 tokenURI
function imageOf(uri: string): string | undefined {
  try {
    const m = /^data:application\/json;base64,(.*)$/s.exec(uri);
    return m ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)))).image : undefined;
  } catch {
    return undefined;
  }
}

function useTreasuryBars() {
  const client = usePublicClient();
  return useQuery({
    queryKey: ["treasury-bars", core],
    enabled: Boolean(client && core),
    refetchInterval: 60_000,
    queryFn: async () => {
      const ids = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
      const owners = await client!.multicall({ multicallAddress: MULTICALL3,
        contracts: ids.map((id) => ({ address: BARS, abi: barsAbi, functionName: "ownerOf", args: [BigInt(id)] }) as const),
      });
      const holders = HOLDERS.map((h) => h.toLowerCase());
      const held = ids.filter((_, i) => owners[i].status === "success" && holders.includes((owners[i].result as string).toLowerCase()));

      const [controller, token] = await client!.multicall({ multicallAddress: MULTICALL3,
        allowFailure: false,
        contracts: [
          { address: core!, abi: priceAbi, functionName: "controller" },
          { address: core!, abi: priceAbi, functionName: "balanceToken" },
        ],
      });
      const [ref, [spot, ok], works, uris] = await Promise.all([
        client!.readContract({ address: controller, abi: priceAbi, functionName: "referencePrice" }),
        client!.readContract({ address: controller, abi: priceAbi, functionName: "spotPrice" }),
        client!.multicall({ multicallAddress: MULTICALL3, allowFailure: false, contracts: held.map((id) => ({ address: BARS, abi: barsAbi, functionName: "work", args: [BigInt(id)] }) as const) }),
        client!.multicall({ multicallAddress: MULTICALL3, allowFailure: false, contracts: held.map((id) => ({ address: BARS, abi: barsAbi, functionName: "tokenURI", args: [BigInt(id)] }) as const) }),
      ]);
      const inside = await client!.multicall({ multicallAddress: MULTICALL3,
        allowFailure: false,
        contracts: works.map((w) => ({ address: token, abi: priceAbi, functionName: "balanceOf", args: [w.vault] }) as const),
      });
      const balance = inside.reduce((a, b) => a + b, 0n);
      const price = ok && spot > ref ? spot : ref;
      const bars: Bar[] = held.map((id, i) => ({ id, image: imageOf(uris[i]) }));
      return { bars, balance, value: (balance * price) / 10n ** 18n };
    },
  });
}

export function TreasuryBars() {
  const { data, isLoading, isError } = useTreasuryBars();
  if (!core) return null;

  return (
    <section className="treasury-bars">
      <h2 className="label">Treasury holdings</h2>
      {isError ? (
        <p className="muted">Bars unavailable</p>
      ) : isLoading || !data ? (
        <p className="muted" aria-busy="true">
          <Sk w="40ch" />
        </p>
      ) : (
        <>
          <p className="muted">
            Held by the protocol: {data.bars.length} Bars · {tokens(data.balance)} {BALANCE_SYMBOL} · {eth(data.value)} ETH
          </p>
          <div className="cgrid">
            {data.bars.map((b) => (
              <a key={b.id} className="ccard" href={`https://opensea.io/item/ethereum/${BARS}/${b.id}`} target="_blank" rel="noreferrer">
                <span className="ccard-art">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <ArtFrame>{b.image ? <img className="tile-bar" src={b.image} alt={`Bar #${b.id}`} loading="lazy" /> : null}</ArtFrame>
                </span>
                <span className="ccard-body ccard-row">Bar #{b.id}</span>
              </a>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
