import { Suspense } from "react";
import { Shell } from "../_components/ui";
import { TemplatesView } from "./_components/templates-view";

export default function TemplatesPage() {
  return (
    <Shell title="Khung bài & Phiếu sản phẩm" description="Khung quyết định bài có những phần nào. Phiếu nhắc AI điều phải nêu và không được viết sai về từng loại hàng.">
      <Suspense>
        <TemplatesView />
      </Suspense>
    </Shell>
  );
}
