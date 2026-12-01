import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount, usePublicClient, useSwitchChain } from "wagmi";
import type { Hash } from "viem";
import { errorMessage } from "../lib/format";
import type { ChainId } from "../deployments";

export type TxStatus =
  | { state: "idle" }
  | { state: "pending"; label: string; hash?: Hash }
  | { state: "success"; label: string; hash: Hash }
  | { state: "error"; message: string; hash?: Hash; from?: string; chainName?: string };

/**
 * Runs a sequence of steps (e.g. approve → swap), waits for each receipt,
 * then refreshes all on-chain reads. Switches the wallet to `chainId` first
 * (the wallet offers to add the network if it doesn't know it).
 */
export function useTx(chainId: ChainId) {
  const client = usePublicClient({ chainId });
  const { chainId: walletChainId, address } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<TxStatus>({ state: "idle" });

  async function run(steps: { label: string; send: () => Promise<Hash> }[]) {
    if (!client) return false;
    let current = "Switch network";
    let lastHash: Hash | undefined;
    try {
      if (walletChainId !== chainId) {
        setStatus({ state: "pending", label: "Switch network" });
        await switchChainAsync({ chainId });
      }
      let last: { label: string; hash: Hash } | undefined;
      for (const step of steps) {
        current = step.label;
        setStatus({ state: "pending", label: step.label });
        const hash = await step.send();
        lastHash = hash;
        setStatus({ state: "pending", label: step.label, hash });
        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`${step.label}: transaction reverted`);
        last = { label: step.label, hash };
      }
      if (last) setStatus({ state: "success", ...last });
      await queryClient.invalidateQueries();
      return true;
    } catch (err) {
      console.error(`[DEX] ${current} failed`, err);
      setStatus({
        state: "error",
        message: `${current} failed: ${errorMessage(err)}`,
        hash: lastHash,
        from: address,
        chainName: client.chain.name,
      });
      return false;
    }
  }

  return { status, run, busy: status.state === "pending", reset: () => setStatus({ state: "idle" }) };
}
