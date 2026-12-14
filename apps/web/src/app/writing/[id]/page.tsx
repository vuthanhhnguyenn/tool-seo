import { Editor } from "./_components/editor";

export default async function ArticlePage({ params, searchParams }: PageProps<"/writing/[id]">) {
  const { id } = await params;
  const { group, section, offset } = await searchParams;
  const anchor = typeof section === "string" && section && typeof offset === "string" && Number.isSafeInteger(Number(offset))
    ? { sectionId: section, offset: Number(offset) } : null;
  return (
    <main className="editor-page mx-auto flex w-full min-w-0 max-w-[96rem] flex-1 flex-col gap-4 px-3 py-3 sm:px-5 lg:px-8 lg:py-5">
      <Editor key={id} articleId={Number(id)} linkedGroupId={typeof group === "string" ? group : undefined} incomingAnchor={anchor} />
    </main>
  );
}
