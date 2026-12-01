import { useAccount, useWriteContract } from "wagmi";
import { faucetTokenAbi } from "../abis";
import type { PoolState } from "../hooks/usePool";
import { useTx } from "../hooks/useTx";
import { TxStatusView } from "./TxStatusView";

export function Faucet({ pool }: { pool: PoolState }) {
  const { isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const tx = useTx();

  return (
    <section className="card">
      <h2>Test token faucet</h2>
      <p className="small muted">Free test tokens, once per hour per token.</p>
      <div className="row gap">
        {[pool.token0, pool.token1].map((t) => (
          <button
            key={t.address}
            disabled={!isConnected || tx.busy}
            onClick={() =>
              tx.run([
                {
                  label: `Claim ${t.symbol}`,
                  send: () => writeContractAsync({ address: t.address, abi: faucetTokenAbi, functionName: "faucet" }),
                },
              ])
            }
          >
            Get {t.symbol}
          </button>
        ))}
      </div>
      <TxStatusView status={tx.status} />
    </section>
  );
}
