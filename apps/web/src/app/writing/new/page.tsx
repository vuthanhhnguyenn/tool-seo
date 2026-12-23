import { Suspense } from "react";
import { NewArticle } from "../_components/new-article";
import { Shell, Spinner } from "../../_components/ui";
import { BatchEntry } from "../_components/batch-access";

export default function NewWritingPage() {
  return <Shell title="Viết bài mới" description="Điền từ khóa chính, phần còn lại có thể để mặc định." actions={<BatchEntry />}><Suspense fallback={<Spinner />}><NewArticle /></Suspense></Shell>;
}
