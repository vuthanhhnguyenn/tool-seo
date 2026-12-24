import type { ProductNote } from "@/lib/confirm-product";
import { button, primary } from "./ui";

export const SELLS: Record<ProductNote["sells"], string> = { yes: "Có bán", no: "Không bán", unknown: "Chưa rõ" };

export function SellsChoice({ value, onChange }: { value: ProductNote["sells"]; onChange: (value: ProductNote["sells"]) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">Hupuna có bán sản phẩm này không?</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(SELLS) as ProductNote["sells"][]).map((key) => (
          <button key={key} type="button" className={value === key ? primary : button} aria-pressed={value === key} onClick={() => onChange(key)}>
            {SELLS[key]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
