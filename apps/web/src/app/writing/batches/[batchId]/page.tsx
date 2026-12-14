import Link from "next/link";
import { button, Shell } from "../../../_components/ui";
import { BatchStatus } from "../../_components/batch-status";

export default async function WritingBatchStatusPage({ params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  return (
    <Shell title="Lượt viết theo lô" actions={<Link href="/writing/batches" className={button}>Tạo lượt viết</Link>}>
      <BatchStatus key={batchId} batchId={batchId} />
    </Shell>
  );
}
