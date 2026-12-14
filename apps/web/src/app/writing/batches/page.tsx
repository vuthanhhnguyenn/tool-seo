import Link from "next/link";
import { button, Shell } from "../../_components/ui";
import { BatchAccess } from "../_components/batch-access";

export default function WritingBatchesPage() {
  return (
    <Shell title="Viết theo lô" actions={<Link href="/writing" className={button}>Bài viết</Link>}>
      <BatchAccess />
    </Shell>
  );
}
