import { useState } from "react";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, usePublicClient, useReadContract, useSignTypedData, useWriteContract } from "wagmi";
import { eip712SwapAbi, liquidityPoolAbi } from "../abis";
import type { Deployment } from "../deployments";
import type { PoolState } from "../hooks/usePool";
import { useTx } from "../hooks/useTx";
import { applySlippage, deadline, errorMessage, fmt, safeParse } from "../lib/format";
import { Slippage } from "./Slippage";
import { TokenInput } from "./TokenInput";
import { TxStatusView } from "./TxStatusView";

const SWAP_REQUEST_TYPES = {
  SwapRequest: [
    { name: "pool", type: "address" },
    { name: "sender", type: "address" },
    { name: "tokenIn", type: "address" },
    { name: "tokenOut", type: "address" },
    { name: "amountIn", type: "uint256" },
    { name: "minAmountOut", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

type Mode = "direct" | "signed";

export function Swap({ d, pool }: { d: Deployment; pool: PoolState }) {
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: d.chainId });
  const { writeContractAsync } = useWriteContract();
  const { signTypedDataAsync } = useSignTypedData();
  const tx = useTx(d.chainId);

  const [zeroForOne, setZeroForOne] = useState(true);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(50);
  const [mode, setMode] = useState<Mode>("direct");

  const tIn = zeroForOne ? pool.token0 : pool.token1;
  const tOut = zeroForOne ? pool.token1 : pool.token0;
  const reserveIn = zeroForOne ? pool.reserve0 : pool.reserve1;
  const reserveOut = zeroForOne ? pool.reserve1 : pool.reserve0;
  const amountIn = safeParse(amount, tIn.decimals);

  const quote = useReadContract({
    chainId: d.chainId,
    address: d.pool,
    abi: liquidityPoolAbi,
    functionName: "getAmountOut",
    args: amountIn ? [tIn.address, tOut.address, amountIn] : undefined,
    query: { enabled: !!amountIn },
  });
  const [amountOut, feeAmount] = quote.data ?? [];
  const minOut = amountOut !== undefined ? applySlippage(amountOut, slippage) : undefined;

  // Price impact excludes the protocol fee: compares the AMM output with the spot-price output.
  let priceImpact: number | undefined;
  if (amountIn && amountOut !== undefined && feeAmount !== undefined && reserveIn > 0n) {
    const ideal = (amountIn * reserveOut) / reserveIn;
    if (ideal > 0n) priceImpact = Number(((ideal - (amountOut + feeAmount)) * 1_000_000n) / ideal) / 10_000;
  }

  const insufficient = amountIn !== undefined && tIn.balance < amountIn;
  const needsApproval = amountIn !== undefined && tIn.allowance < amountIn;

  async function onSwap() {
    if (!amountIn || minOut === undefined || !address || !client) return;
    const steps = [];
    if (needsApproval) {
      steps.push({
        label: `Approve ${tIn.symbol}`,
        send: () =>
          writeContractAsync({ chainId: d.chainId, address: tIn.address, abi: erc20Abi, functionName: "approve", args: [d.pool, amountIn] }),
      });
    }
    if (mode === "direct") {
      steps.push({
        label: `Swap ${tIn.symbol} → ${tOut.symbol}`,
        send: () =>
          writeContractAsync({
            chainId: d.chainId,
            address: d.pool,
            abi: liquidityPoolAbi,
            functionName: "swapExactTokensForTokens",
            args: [tIn.address, tOut.address, amountIn, minOut, deadline()],
          }),
      });
    } else {
      steps.push({
        label: `Signed swap ${tIn.symbol} → ${tOut.symbol}`,
        send: async () => {
          const nonce = await client.readContract({
            address: d.eip712Swap,
            abi: eip712SwapAbi,
            functionName: "getNonce",
            args: [address],
          });
          const request = {
            pool: d.pool,
            sender: address,
            tokenIn: tIn.address,
            tokenOut: tOut.address,
            amountIn,
            minAmountOut: minOut,
            nonce,
            deadline: deadline(),
          };
          const signature = await signTypedDataAsync({
            domain: { name: "EIP712Swap", version: "1", chainId: d.chainId, verifyingContract: d.eip712Swap },
            types: SWAP_REQUEST_TYPES,
            primaryType: "SwapRequest",
            message: request,
          });
          return writeContractAsync({
            chainId: d.chainId,
            address: d.eip712Swap,
            abi: eip712SwapAbi,
            functionName: "executeSwap",
            args: [request, signature],
          });
        },
      });
    }
    if (await tx.run(steps)) setAmount("");
  }

  let buttonLabel = mode === "direct" ? "Swap" : "Sign & swap";
  if (!isConnected) buttonLabel = "Connect a wallet";
  else if (!amountIn) buttonLabel = "Enter an amount";
  else if (insufficient) buttonLabel = `Insufficient ${tIn.symbol}`;
  else if (quote.error) buttonLabel = "Cannot quote";
  else if (needsApproval) buttonLabel = `Approve ${tIn.symbol} & ${mode === "direct" ? "swap" : "sign"}`;

  return (
    <div className="stack">
      <div className="segmented wide">
        <button className={mode === "direct" ? "active" : ""} onClick={() => setMode("direct")}>
          Direct swap
        </button>
        <button className={mode === "signed" ? "active" : ""} onClick={() => setMode("signed")}>
          Signed (EIP-712)
        </button>
      </div>
      {mode === "signed" && (
        <p className="small muted">
          You sign a typed SwapRequest off-chain; the EIP712Swap contract verifies the signature and nonce, then
          executes it on the pool. Any relayer could submit it — here your wallet submits it.
        </p>
      )}

      <TokenInput label="You pay" token={tIn} value={amount} onChange={setAmount} />
      <button
        className="flip"
        aria-label="Switch tokens"
        onClick={() => {
          setZeroForOne(!zeroForOne);
          setAmount(amountOut !== undefined ? formatUnits(amountOut, tOut.decimals) : "");
        }}
      >
        ↓↑
      </button>
      <TokenInput
        label="You receive"
        token={tOut}
        value={amountOut !== undefined ? formatUnits(amountOut, tOut.decimals) : ""}
        readOnly
      />

      <Slippage value={slippage} onChange={setSlippage} />

      {amountIn !== undefined && quote.error && <div className="notice error">{errorMessage(quote.error)}</div>}
      {amountOut !== undefined && (
        <dl className="details">
          <dt>Rate</dt>
          <dd>
            1 {tIn.symbol} ≈{" "}
            {amountIn
              ? (Number(formatUnits(amountOut, tOut.decimals)) / Number(formatUnits(amountIn, tIn.decimals))).toLocaleString(
                  "en-US",
                  { maximumSignificantDigits: 6 },
                )
              : "—"}{" "}
            {tOut.symbol}
          </dd>
          <dt>Minimum received</dt>
          <dd>
            {fmt(minOut, tOut.decimals)} {tOut.symbol}
          </dd>
          <dt>Fee ({pool.feeBps / 100}%)</dt>
          <dd>
            {fmt(feeAmount, tOut.decimals)} {tOut.symbol}
          </dd>
          <dt>Price impact</dt>
          <dd className={priceImpact !== undefined && priceImpact > 5 ? "danger" : ""}>
            {priceImpact !== undefined ? `${priceImpact.toFixed(2)}%` : "—"}
          </dd>
        </dl>
      )}

      <button
        className="primary"
        disabled={!isConnected || !amountIn || insufficient || !!quote.error || amountOut === undefined || tx.busy}
        onClick={onSwap}
      >
        {tx.busy ? "Working…" : buttonLabel}
      </button>
      <TxStatusView status={tx.status} />
    </div>
  );
}
