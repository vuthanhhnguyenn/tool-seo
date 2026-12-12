import { Shell, button } from "../_components/ui";
import { ArticleList } from "./_components/article-list";
import Link from "next/link";

export default function WritingPage() {
  return (
    <Shell title="Bài viết" description="Quản lý các bài viết đang tạo và đã hoàn thành." actions={<Link href="/writing/new" className={button}>+ Viết bài mới</Link>}>
      <ArticleList />
    </Shell>
  );
}
