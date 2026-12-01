import { formatUnits } from "viem";
import type { PoolState } from "../hooks/usePool";
import { fmt } from "../lib/format";

export function PoolStats({ pool }: { pool: PoolState }) {
  const r0 = Number(formatUnits(pool.reserve0, pool.token0.decimals));
  const r1 = Number(formatUnits(pool.reserve1, pool.token1.decimals));
  const price = r0 > 0 ? r1 / r0 : undefined;

  return (
    <section className="card">
      <h2>
        {pool.token0.symbol} / {pool.token1.symbol}
      </h2>
      <div className="stats">
        <Stat
          label="Price"
          value={price ? price.toLocaleString("en-US", { maximumSignificantDigits: 6 }) : "—"}
          unit={`${pool.token1.symbol} per ${pool.token0.symbol}`}
        />
        <Stat
          label="TVL"
          value={(r1 * 2).toLocaleString("en-US", { maximumFractionDigits: 0 })}
          unit={pool.token1.symbol}
        />
        <Stat label={`${pool.token0.symbol} reserve`} value={fmt(pool.reserve0, pool.token0.decimals, 2)} />
        <Stat label={`${pool.token1.symbol} reserve`} value={fmt(pool.reserve1, pool.token1.decimals, 2)} />
        <Stat label="Swap fee" value={`${pool.feeBps / 100}%`} unit="to LPs" />
        <Stat label="LP supply" value={fmt(pool.totalSupply, 18, 2)} />
      </div>
    </section>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="stat">
      <div className="small muted">{label}</div>
      <div className="stat-value">{value}</div>
      {unit && <div className="small muted">{unit}</div>}
    </div>
  );
}
