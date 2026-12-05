import { Shell } from "../_components/ui";
import { ArticleList } from "./_components/article-list";
import { NewArticle } from "./_components/new-article";

export default function WritingPage() {
  return (
    <Shell title="Viết bài">
      <NewArticle />
      <ArticleList />
    </Shell>
  );
}
