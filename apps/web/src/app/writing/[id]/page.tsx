import { Editor } from "./_components/editor";

export default async function ArticlePage({ params }: PageProps<"/writing/[id]">) {
  const { id } = await params;
  return (
    <main className="editor-page mx-auto flex w-full min-w-0 max-w-[96rem] flex-1 flex-col gap-4 px-3 py-3 sm:px-5 lg:px-8 lg:py-5">
      <Editor articleId={Number(id)} />
    </main>
  );
}
