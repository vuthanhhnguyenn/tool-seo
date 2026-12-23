export function Switch({ on, label, disabled, onChange, small }: {
  on: boolean;
  label: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  small?: boolean;
}) {
  return (
    // The visible part can be small; the area to tap stays large enough for a finger.
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className="grid min-h-9 pointer-coarse:min-h-11 shrink-0 place-items-center rounded-full disabled:opacity-60">
      <span aria-hidden="true" className={`relative block rounded-full transition-colors duration-300 ${small ? "h-6 w-10" : "h-8 w-[52px]"} ${on ? "bg-emerald-600" : "bg-slate-400/60"}`}>
        <span className={`absolute left-0.5 top-0.5 rounded-full bg-white shadow transition-transform duration-300 ease-(--ease) ${small ? "size-5" : "size-7"} ${on ? (small ? "translate-x-4" : "translate-x-5") : ""}`} />
      </span>
    </button>
  );
}
