export const LIMITS = { title: [50, 60], h1: [40, 75], meta: [120, 160] } as const;

/** Character count against the onpage range; red outside it. */
export function Counter({ text, range }: { text: string; range: readonly [number, number] }) {
  const length = [...text.normalize("NFC")].length;
  const fine = length >= range[0] && length <= range[1];
  return (
    <span className={`text-xs whitespace-nowrap ${fine ? "text-muted" : "text-danger"}`}>
      {length}/{range[0]}–{range[1]} ký tự
    </span>
  );
}
