import type { Address } from "viem";
import type { config } from "./wagmi";

export type ChainId = (typeof config.chains)[number]["id"];

export type Deployment = {
  chainId: ChainId;
  startBlock: number;
  pool: Address;
  eip712Swap: Address;
  feeManager: Address;
  token0: Address;
  token1: Address;
  faucet: boolean;
};

// Files are written by `forge script script/Deploy.s.sol` into ./deployments/<chainId>.json
const files = import.meta.glob<Deployment>("./deployments/*.json", { eager: true, import: "default" });

export const deployments: Record<number, Deployment> = Object.fromEntries(
  Object.values(files).map((d) => [d.chainId, d]),
);

export function getDeployment(chainId: number | undefined): Deployment | undefined {
  return chainId === undefined ? undefined : deployments[chainId];
}
