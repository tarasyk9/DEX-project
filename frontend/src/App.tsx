import { useState } from "react";
import { useAccount, useSwitchChain } from "wagmi";
import { Activity } from "./components/Activity";
import { ConnectButton } from "./components/ConnectButton";
import { Faucet } from "./components/Faucet";
import { Liquidity } from "./components/Liquidity";
import { PoolStats } from "./components/PoolStats";
import { Swap } from "./components/Swap";
import { config } from "./wagmi";
import { deployments, getDeployment } from "./deployments";
import { usePool } from "./hooks/usePool";
import { errorMessage } from "./lib/format";

const supportedChains = config.chains.filter((c) => deployments[c.id]);
const defaultChainId = supportedChains[0]?.id;

export default function App() {
  const { chainId: walletChainId, isConnected } = useAccount();
  const { switchChain } = useSwitchChain();
  const [tab, setTab] = useState<"swap" | "pool">("swap");

  const wrongNetwork = isConnected && !getDeployment(walletChainId);
  const chainId = isConnected && !wrongNetwork ? walletChainId : defaultChainId;
  const d = getDeployment(chainId);
  const { pool, isLoading, error } = usePool(d);

  return (
    <div className="app">
      <header>
        <div className="logo">
          <span className="logo-mark">◆</span> DEX
        </div>
        <ConnectButton />
      </header>

      {wrongNetwork && (
        <div className="notice error banner">
          This network has no DEX deployment. Switch to:{" "}
          {supportedChains.map((c) => (
            <button key={c.id} onClick={() => switchChain({ chainId: c.id })}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {!d && (
        <div className="notice error banner">
          No deployments found. Run the deploy script (see README) to generate <code>src/deployments/*.json</code>.
        </div>
      )}
      {error && <div className="notice error banner">Failed to read the pool: {errorMessage(error)}</div>}
      {isLoading && <div className="notice banner">Loading pool…</div>}

      {d && pool && (
        <main>
          <section className="card trade">
            <div className="tabs">
              <button className={tab === "swap" ? "active" : ""} onClick={() => setTab("swap")}>
                Swap
              </button>
              <button className={tab === "pool" ? "active" : ""} onClick={() => setTab("pool")}>
                Liquidity
              </button>
            </div>
            {tab === "swap" ? <Swap d={d} pool={pool} /> : <Liquidity d={d} pool={pool} />}
          </section>
          <aside className="side">
            <PoolStats pool={pool} />
            {d.faucet && <Faucet d={d} pool={pool} />}
            <Activity d={d} pool={pool} />
          </aside>
        </main>
      )}
    </div>
  );
}
