import { BaseError, formatUnits, parseUnits } from "viem";

export function fmt(value: bigint | undefined, decimals: number | undefined, maxFraction = 4): string {
  if (value === undefined || decimals === undefined) return "—";
  const n = Number(formatUnits(value, decimals));
  return n.toLocaleString("en-US", { maximumFractionDigits: n !== 0 && Math.abs(n) < 1 ? 6 : maxFraction });
}

export function safeParse(value: string, decimals: number | undefined): bigint | undefined {
  if (!value || decimals === undefined) return undefined;
  try {
    const parsed = parseUnits(value.trim(), decimals);
    return parsed > 0n ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function applySlippage(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10_000 - slippageBps)) / 10_000n;
}

export function deadline(minutes = 20): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + minutes * 60);
}

export function errorMessage(err: unknown): string {
  if (err instanceof BaseError) {
    const code = (err.walk((e) => typeof (e as { code?: unknown }).code === "number") as { code?: number } | null)?.code;
    if (code === -32002)
      return "Your wallet has a pending request or its RPC is unavailable. Open the wallet, finish or reject any pending request, check that it is on the right network, and try again.";
    if (code === 4001) return "Request rejected in the wallet.";
    const reverted = err.walk((e) => (e as { data?: { errorName?: string } }).data?.errorName !== undefined) as
      | { data?: { errorName?: string; args?: readonly unknown[] } }
      | null;
    if (reverted?.data?.errorName) {
      const args = reverted.data.args?.length ? `(${reverted.data.args.map(String).join(", ")})` : "";
      return `Contract reverted: ${reverted.data.errorName}${args}`;
    }
    // Unknown/internal RPC errors hide the wallet's real message in `details`.
    const details = err.details && !err.shortMessage.includes(err.details) ? ` — ${err.details}` : "";
    return `${err.shortMessage}${details}${code !== undefined ? ` (code ${code})` : ""}`;
  }
  return err instanceof Error ? err.message : String(err);
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
