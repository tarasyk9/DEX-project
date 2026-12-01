const OPTIONS = [10, 50, 100];

export function Slippage({ value, onChange }: { value: number; onChange: (bps: number) => void }) {
  return (
    <div className="row small muted">
      <span>Slippage tolerance</span>
      <span className="segmented">
        {OPTIONS.map((bps) => (
          <button key={bps} className={bps === value ? "active" : ""} onClick={() => onChange(bps)}>
            {bps / 100}%
          </button>
        ))}
      </span>
    </div>
  );
}
