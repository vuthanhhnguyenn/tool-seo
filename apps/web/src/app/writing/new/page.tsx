import { Suspense } from "react";
import { NewArticle } from "../_components/new-article";
import { Shell, Spinner } from "../../_components/ui";

export default function NewWritingPage() {
  return <Shell title="Viết bài mới"><Suspense fallback={<Spinner />}><NewArticle /></Suspense></Shell>;
}
