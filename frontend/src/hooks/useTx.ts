import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount, useConfig, usePublicClient, useSwitchChain } from "wagmi";
import { getConnectorClient } from "wagmi/actions";
import type { Address, Hash } from "viem";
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
const NONCE_ERROR = /nonce too low|nonce has already been used|already known|replacement transaction underpriced/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useTx(chainId: ChainId) {
  const config = useConfig();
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
        const hash = await sendWithRetry(step.send);
        lastHash = hash;
        setStatus({ state: "pending", label: step.label, hash });
        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`${step.label}: transaction reverted`);
        if (step !== steps[steps.length - 1] && address) await waitForWalletNonce(address, hash);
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

  // A wallet's own RPC can lag behind ours; if it hands out a stale nonce, retry.
  async function sendWithRetry(send: () => Promise<Hash>): Promise<Hash> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await send();
      } catch (err) {
        if (attempt >= 3 || !NONCE_ERROR.test(String((err as Error)?.message))) throw err;
        await sleep(3000);
      }
    }
  }

  // Wait until the wallet's RPC has seen the previous transaction, so the next one gets a fresh nonce.
  async function waitForWalletNonce(from: Address, hash: Hash) {
    try {
      const tx = await client!.getTransaction({ hash });
      const wallet = await getConnectorClient(config, { chainId });
      for (let i = 0; i < 20; i++) {
        const count = await wallet.request({
          method: "eth_getTransactionCount",
          params: [from, "pending"],
        } as never);
        if (BigInt(count as string) > BigInt(tx.nonce)) return;
        await sleep(1500);
      }
    } catch {
      await sleep(3000); // provider doesn't support the call — fall back to a short pause
    }
  }

  return { status, run, busy: status.state === "pending", reset: () => setStatus({ state: "idle" }) };
}
