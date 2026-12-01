import { useState } from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { shortAddress } from "../lib/format";

export function ConnectButton() {
  const { address, isConnected, chain } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);

  if (isConnected && address) {
    return (
      <div className="row gap">
        <span className="chip">{chain?.name ?? "Unknown network"}</span>
        <button onClick={() => disconnect()} title="Disconnect">
          {shortAddress(address)}
        </button>
      </div>
    );
  }

  return (
    <div className="connect">
      <button className="primary" onClick={() => setOpen(!open)} disabled={isPending}>
        {isPending ? "Connecting…" : "Connect wallet"}
      </button>
      {open && (
        <div className="menu">
          {connectors.map((c) => (
            <button
              key={c.uid}
              onClick={() => {
                connect({ connector: c });
                setOpen(false);
              }}
            >
              {c.name}
            </button>
          ))}
          {error && <div className="small danger">{error.message}</div>}
        </div>
      )}
    </div>
  );
}
