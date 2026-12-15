import Link from "next/link";
import { button, Shell } from "../../../_components/ui";
import { BatchAccess } from "../../_components/batch-access";

export default function NewWritingBatchPage() {
  return (
    <Shell title="Viết theo lô" actions={<Link href="/writing/batches" className={button}>Danh sách lô</Link>}>
      <BatchAccess />
    </Shell>
  );
}
