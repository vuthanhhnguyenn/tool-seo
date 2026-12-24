import Link from "next/link";
import { button, Shell } from "../../../_components/ui";
import { BatchAccess } from "../../_components/batch-access";
import { ManyTopics } from "../../_components/many-topics";

export default function NewWritingBatchPage() {
  return (
    <Shell title="Viết theo lô" description="Mỗi từ khóa một bài. AI viết lần lượt, bạn có thể đóng trang." actions={<Link href="/writing/batches" className={button}>Danh sách lô</Link>}>
      <ManyTopics />
      <BatchAccess />
    </Shell>
  );
}
