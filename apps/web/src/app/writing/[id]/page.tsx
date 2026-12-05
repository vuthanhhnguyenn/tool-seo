import { Shell } from "../../_components/ui";
import { Editor } from "./_components/editor";

export default async function ArticlePage({ params }: PageProps<"/writing/[id]">) {
  const { id } = await params;
  return (
    <Shell title={`Bài viết #${id}`}>
      <Editor articleId={Number(id)} />
    </Shell>
  );
}
