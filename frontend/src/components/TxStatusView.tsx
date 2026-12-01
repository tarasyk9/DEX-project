import { useAccount } from "wagmi";
import type { TxStatus } from "../hooks/useTx";

export function TxStatusView({ status }: { status: TxStatus }) {
  const { chain } = useAccount();
  const explorer = chain?.blockExplorers?.default.url;
  if (status.state === "idle") return null;

  if (status.state === "error")
    return (
      <div className="notice error">
        {status.message}
        <div className="small">
          Network: {status.chainName ?? "—"} · From: {status.from ?? "—"}
          {status.hash && (
            <>
              {" · Tx: "}
              {explorer ? (
                <a href={`${explorer}/tx/${status.hash}`} target="_blank" rel="noreferrer">
                  {status.hash}
                </a>
              ) : (
                <code>{status.hash}</code>
              )}
            </>
          )}
        </div>
      </div>
    );

  const link =
    "hash" in status && status.hash ? (
      explorer ? (
        <a href={`${explorer}/tx/${status.hash}`} target="_blank" rel="noreferrer">
          view tx
        </a>
      ) : (
        <code>{status.hash.slice(0, 10)}…</code>
      )
    ) : null;

  if (status.state === "pending")
    return (
      <div className="notice">
        <span className="spinner" /> {status.label}
        {status.hash ? " — waiting for confirmation" : " — confirm in your wallet"} {link}
      </div>
    );

  return (
    <div className="notice success">
      {status.label} confirmed {link}
    </div>
  );
}
