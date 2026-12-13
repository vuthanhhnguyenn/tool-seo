import { RunView } from "./_components/run-view";

export default async function RunPage({ params }: PageProps<"/research/[id]">) {
  const { id } = await params;
  return (
    <main className="page-shell mx-auto flex w-full min-w-0 max-w-[96rem] flex-1 flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <RunView runId={Number(id)} />
    </main>
  );
}
