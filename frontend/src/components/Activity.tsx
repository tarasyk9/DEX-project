import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { liquidityPoolAbi } from "../abis";
import type { Deployment } from "../deployments";
import type { PoolState } from "../hooks/usePool";
import { fmt, shortAddress } from "../lib/format";

const SHOWN = new Set(["Swap", "LiquidityAdded", "LiquidityRemoved"]);

export function Activity({ d, pool }: { d: Deployment; pool: PoolState }) {
  const client = usePublicClient({ chainId: d.chainId });
  const explorer = client?.chain.blockExplorers?.default.url;

  const { data, error } = useQuery({
    queryKey: ["activity", d.chainId, d.pool],
    enabled: !!client,
    refetchInterval: 15_000,
    queryFn: async () => {
      const logs = await client!.getContractEvents({
        address: d.pool,
        abi: liquidityPoolAbi,
        fromBlock: BigInt(d.startBlock),
        toBlock: "latest",
      });
      return logs.filter((l) => SHOWN.has(l.eventName)).reverse().slice(0, 15);
    },
  });

  const symbol = (addr: string) => (addr.toLowerCase() === pool.token0.address.toLowerCase() ? pool.token0 : pool.token1);

  return (
    <section className="card">
      <h2>Recent activity</h2>
      {error && <p className="small muted">Could not load events from this RPC.</p>}
      {data && data.length === 0 && <p className="small muted">No activity yet.</p>}
      <ul className="activity">
        {data?.map((log) => {
          let who = "";
          let text = "";
          if (log.eventName === "Swap") {
            const a = log.args as { _sender: string; _tokenIn: string; _tokenOut: string; _amountIn: bigint; _amountOut: bigint };
            const tin = symbol(a._tokenIn);
            const tout = symbol(a._tokenOut);
            who = a._sender;
            text = `Swap ${fmt(a._amountIn, tin.decimals)} ${tin.symbol} → ${fmt(a._amountOut, tout.decimals)} ${tout.symbol}`;
          } else {
            const a = log.args as { provider: string; amount0: bigint; amount1: bigint };
            who = a.provider;
            text = `${log.eventName === "LiquidityAdded" ? "Add" : "Remove"} ${fmt(a.amount0, pool.token0.decimals)} ${
              pool.token0.symbol
            } + ${fmt(a.amount1, pool.token1.decimals)} ${pool.token1.symbol}`;
          }
          return (
            <li key={`${log.transactionHash}-${log.logIndex}`}>
              <span className={`tag ${log.eventName === "Swap" ? "" : "tag-lp"}`}>
                {log.eventName === "Swap" ? "Swap" : "LP"}
              </span>
              <span className="grow">{text}</span>
              {explorer ? (
                <a className="small" href={`${explorer}/tx/${log.transactionHash}`} target="_blank" rel="noreferrer">
                  {shortAddress(who)}
                </a>
              ) : (
                <span className="small muted">{shortAddress(who)}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
