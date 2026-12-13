export function ResearchModeField({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-start gap-3 py-1">
      <input className="mt-1.5 size-4" type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="grid gap-0.5">
        <span className="font-medium">Sản phẩm chưa có dữ liệu (AI tự tìm tài liệu)</span>
        <span className="text-xs text-muted">AI tự tìm tài liệu; nội dung trong ô “Thông tin của Hupuna” sẽ không được gửi khi bật chế độ này.</span>
      </span>
    </label>
  );
}
