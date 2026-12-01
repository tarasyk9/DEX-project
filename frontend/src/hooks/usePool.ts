import { erc20Abi, type Address } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import { feeManagerAbi, liquidityPoolAbi } from "../abis";
import type { Deployment } from "../deployments";

export type TokenInfo = {
  address: Address;
  symbol: string;
  decimals: number;
  balance: bigint;
  allowance: bigint;
};

export type PoolState = {
  token0: TokenInfo;
  token1: TokenInfo;
  reserve0: bigint;
  reserve1: bigint;
  totalSupply: bigint;
  lpBalance: bigint;
  feeBps: number;
};

const ZERO = "0x0000000000000000000000000000000000000000" as const;

/** Reads everything the UI needs about the pool and the connected account in one multicall. */
export function usePool(d: Deployment | undefined) {
  const { address } = useAccount();
  const user = address ?? ZERO;

  const token = (t: Address) =>
    [
      { address: t, abi: erc20Abi, functionName: "symbol" },
      { address: t, abi: erc20Abi, functionName: "decimals" },
      { address: t, abi: erc20Abi, functionName: "balanceOf", args: [user] },
      { address: t, abi: erc20Abi, functionName: "allowance", args: [user, d!.pool] },
    ] as const;

  const query = useReadContracts({
    allowFailure: false,
    contracts: d
      ? ([
          ...token(d.token0),
          ...token(d.token1),
          { address: d.pool, abi: liquidityPoolAbi, functionName: "getReserves" },
          { address: d.pool, abi: liquidityPoolAbi, functionName: "totalSupply" },
          { address: d.pool, abi: liquidityPoolAbi, functionName: "balanceOf", args: [user] },
          { address: d.feeManager, abi: feeManagerAbi, functionName: "fee" },
        ] as const)
      : undefined,
    query: { enabled: !!d, refetchInterval: 12_000 },
  });

  let pool: PoolState | undefined;
  if (d && query.data) {
    const [s0, dec0, bal0, al0, s1, dec1, bal1, al1, reserves, totalSupply, lpBalance, fee] = query.data;
    pool = {
      token0: { address: d.token0, symbol: s0, decimals: dec0, balance: bal0, allowance: al0 },
      token1: { address: d.token1, symbol: s1, decimals: dec1, balance: bal1, allowance: al1 },
      reserve0: reserves[0],
      reserve1: reserves[1],
      totalSupply,
      lpBalance,
      feeBps: Number(fee),
    };
  }

  return { pool, isLoading: query.isLoading, error: query.error };
}
