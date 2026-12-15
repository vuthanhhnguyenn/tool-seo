import Link from "next/link";
import { primary, Shell } from "../../_components/ui";
import { BatchList } from "../_components/batch-list";

export default function WritingBatchesPage() {
  return (
    <Shell title="Viết theo lô" actions={<Link href="/writing/batches/new" className={primary}>Tạo lượt mới</Link>}>
      <BatchList />
    </Shell>
  );
}
