import { PipelineWorkspace } from "../_components/pipeline-workspace";

export default async function PipelineDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="page-shell mx-auto flex w-full min-w-0 max-w-[78rem] flex-1 flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <PipelineWorkspace pipelineId={id} />
    </main>
  );
}
