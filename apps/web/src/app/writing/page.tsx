import { Shell, button } from "../_components/ui";
import { ArticleList } from "./_components/article-list";
import { BatchEntry } from "./_components/batch-access";
import Link from "next/link";

export default function WritingPage() {
  return (
    <Shell title="Bài viết" description="Xem các bài viết theo trạng thái và mở bài để tiếp tục chỉnh sửa." actions={(
      <><BatchEntry /><Link href="/writing/new" className={button}>+ Viết bài mới</Link></>
    )}>
      <ArticleList />
    </Shell>
  );
}
