import type { TokenInfo } from "../hooks/usePool";
import { fmt } from "../lib/format";
import { formatUnits } from "viem";

type Props = {
  label: string;
  token: TokenInfo;
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  showMax?: boolean;
};

export function TokenInput({ label, token, value, onChange, readOnly, showMax = true }: Props) {
  return (
    <div className="token-input">
      <div className="row muted small">
        <span>{label}</span>
        <span>
          Balance: {fmt(token.balance, token.decimals)}
          {showMax && !readOnly && token.balance > 0n && (
            <button className="link" onClick={() => onChange?.(formatUnits(token.balance, token.decimals))}>
              Max
            </button>
          )}
        </span>
      </div>
      <div className="row">
        <input
          inputMode="decimal"
          placeholder="0.0"
          value={value}
          readOnly={readOnly}
          onChange={(e) => {
            const v = e.target.value.replace(",", ".");
            if (/^\d*\.?\d*$/.test(v)) onChange?.(v);
          }}
        />
        <span className="token-pill">{token.symbol}</span>
      </div>
    </div>
  );
}
