import { Suspense } from "react";
import { NewArticle } from "../_components/new-article";
import { Shell } from "../../_components/ui";

export default function NewWritingPage() {
  return <Shell title="Viết bài" description="Tạo một bài viết mới từ từ khóa chính."><Suspense><NewArticle /></Suspense></Shell>;
}
