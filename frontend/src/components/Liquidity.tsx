import { useState } from "react";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useWriteContract } from "wagmi";
import { liquidityPoolAbi } from "../abis";
import type { Deployment } from "../deployments";
import type { PoolState, TokenInfo } from "../hooks/usePool";
import { useTx } from "../hooks/useTx";
import { applySlippage, deadline, fmt, safeParse } from "../lib/format";
import { Slippage } from "./Slippage";
import { TokenInput } from "./TokenInput";
import { TxStatusView } from "./TxStatusView";

export function Liquidity({ d, pool }: { d: Deployment; pool: PoolState }) {
  const [tab, setTab] = useState<"add" | "remove">("add");
  return (
    <div className="stack">
      <Position pool={pool} />
      <div className="segmented wide">
        <button className={tab === "add" ? "active" : ""} onClick={() => setTab("add")}>
          Add
        </button>
        <button className={tab === "remove" ? "active" : ""} onClick={() => setTab("remove")}>
          Remove
        </button>
      </div>
      {tab === "add" ? <Add d={d} pool={pool} /> : <Remove d={d} pool={pool} />}
    </div>
  );
}

function Position({ pool }: { pool: PoolState }) {
  if (pool.lpBalance === 0n) return <p className="small muted">You have no liquidity in this pool yet.</p>;
  const share = pool.totalSupply > 0n ? Number((pool.lpBalance * 1_000_000n) / pool.totalSupply) / 10_000 : 0;
  const u0 = (pool.lpBalance * pool.reserve0) / pool.totalSupply;
  const u1 = (pool.lpBalance * pool.reserve1) / pool.totalSupply;
  return (
    <dl className="details card-inset">
      <dt>Your LP tokens</dt>
      <dd>{fmt(pool.lpBalance, 18, 6)} DEX-LP</dd>
      <dt>Pool share</dt>
      <dd>{share.toFixed(4)}%</dd>
      <dt>Pooled {pool.token0.symbol}</dt>
      <dd>{fmt(u0, pool.token0.decimals)}</dd>
      <dt>Pooled {pool.token1.symbol}</dt>
      <dd>{fmt(u1, pool.token1.decimals)}</dd>
    </dl>
  );
}

function Add({ d, pool }: { d: Deployment; pool: PoolState }) {
  const { isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const tx = useTx(d.chainId);
  const [a0, setA0] = useState("");
  const [a1, setA1] = useState("");
  const [slippage, setSlippage] = useState(50);
  const hasReserves = pool.reserve0 > 0n && pool.reserve1 > 0n;

  // Keep the two inputs at the current pool ratio (the contract would refund nothing, it just takes less).
  function paired(value: string, from: TokenInfo, to: TokenInfo, rFrom: bigint, rTo: bigint, set: (v: string) => void) {
    const parsed = safeParse(value, from.decimals);
    if (!hasReserves) return;
    set(parsed ? formatUnits((parsed * rTo) / rFrom, to.decimals) : "");
  }

  const amount0 = safeParse(a0, pool.token0.decimals);
  const amount1 = safeParse(a1, pool.token1.decimals);
  const insufficient0 = amount0 !== undefined && pool.token0.balance < amount0;
  const insufficient1 = amount1 !== undefined && pool.token1.balance < amount1;

  const share =
    amount0 && hasReserves ? Number((amount0 * 1_000_000n) / (pool.reserve0 + amount0)) / 10_000 : amount0 ? 100 : 0;

  async function onAdd() {
    if (!amount0 || !amount1) return;
    const steps = [];
    for (const [token, amount] of [
      [pool.token0, amount0],
      [pool.token1, amount1],
    ] as const) {
      if (token.allowance < amount) {
        steps.push({
          label: `Approve ${token.symbol}`,
          send: () =>
            writeContractAsync({ chainId: d.chainId, address: token.address, abi: erc20Abi, functionName: "approve", args: [d.pool, amount] }),
        });
      }
    }
    const min0 = hasReserves ? applySlippage(amount0, slippage) : amount0;
    const min1 = hasReserves ? applySlippage(amount1, slippage) : amount1;
    steps.push({
      label: "Add liquidity",
      send: () =>
        writeContractAsync({
            chainId: d.chainId,
          address: d.pool,
          abi: liquidityPoolAbi,
          functionName: "addLiquidity",
          args: [amount0, amount1, min0, min1, deadline()],
        }),
    });
    if (await tx.run(steps)) {
      setA0("");
      setA1("");
    }
  }

  let label = "Add liquidity";
  if (!isConnected) label = "Connect a wallet";
  else if (!amount0 || !amount1) label = "Enter amounts";
  else if (insufficient0) label = `Insufficient ${pool.token0.symbol}`;
  else if (insufficient1) label = `Insufficient ${pool.token1.symbol}`;

  return (
    <div className="stack">
      {!hasReserves && (
        <div className="notice">The pool is empty: your deposit sets the initial price.</div>
      )}
      <TokenInput
        label={pool.token0.symbol}
        token={pool.token0}
        value={a0}
        onChange={(v) => {
          setA0(v);
          paired(v, pool.token0, pool.token1, pool.reserve0, pool.reserve1, setA1);
        }}
      />
      <div className="plus">+</div>
      <TokenInput
        label={pool.token1.symbol}
        token={pool.token1}
        value={a1}
        onChange={(v) => {
          setA1(v);
          paired(v, pool.token1, pool.token0, pool.reserve1, pool.reserve0, setA0);
        }}
      />
      {hasReserves && <Slippage value={slippage} onChange={setSlippage} />}
      {amount0 !== undefined && amount1 !== undefined && (
        <dl className="details">
          <dt>Share of pool after deposit</dt>
          <dd>{share.toFixed(4)}%</dd>
        </dl>
      )}
      <button
        className="primary"
        disabled={!isConnected || !amount0 || !amount1 || insufficient0 || insufficient1 || tx.busy}
        onClick={onAdd}
      >
        {tx.busy ? "Working…" : label}
      </button>
      <TxStatusView status={tx.status} />
    </div>
  );
}

function Remove({ d, pool }: { d: Deployment; pool: PoolState }) {
  const { isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const tx = useTx(d.chainId);
  const [percent, setPercent] = useState(50);
  const [slippage, setSlippage] = useState(50);

  const liquidity = (pool.lpBalance * BigInt(percent)) / 100n;
  const out0 = pool.totalSupply > 0n ? (liquidity * pool.reserve0) / pool.totalSupply : 0n;
  const out1 = pool.totalSupply > 0n ? (liquidity * pool.reserve1) / pool.totalSupply : 0n;

  async function onRemove() {
    await tx.run([
      {
        label: "Remove liquidity",
        send: () =>
          writeContractAsync({
            chainId: d.chainId,
            address: d.pool,
            abi: liquidityPoolAbi,
            functionName: "removeLiquidity",
            args: [liquidity, applySlippage(out0, slippage), applySlippage(out1, slippage), deadline()],
          }),
      },
    ]);
  }

  return (
    <div className="stack">
      <div className="card-inset">
        <div className="row">
          <span className="big">{percent}%</span>
          <span className="segmented">
            {[25, 50, 75, 100].map((p) => (
              <button key={p} className={p === percent ? "active" : ""} onClick={() => setPercent(p)}>
                {p === 100 ? "Max" : `${p}%`}
              </button>
            ))}
          </span>
        </div>
        <input
          type="range"
          min={1}
          max={100}
          value={percent}
          onChange={(e) => setPercent(Number(e.target.value))}
          aria-label="Percent of liquidity to remove"
        />
      </div>
      <dl className="details">
        <dt>LP tokens to burn</dt>
        <dd>{fmt(liquidity, 18, 6)}</dd>
        <dt>You receive</dt>
        <dd>
          {fmt(out0, pool.token0.decimals)} {pool.token0.symbol}
        </dd>
        <dt />
        <dd>
          {fmt(out1, pool.token1.decimals)} {pool.token1.symbol}
        </dd>
      </dl>
      <Slippage value={slippage} onChange={setSlippage} />
      <button className="primary" disabled={!isConnected || liquidity === 0n || tx.busy} onClick={onRemove}>
        {tx.busy ? "Working…" : !isConnected ? "Connect a wallet" : liquidity === 0n ? "No liquidity" : "Remove liquidity"}
      </button>
      <TxStatusView status={tx.status} />
    </div>
  );
}
