import { PipelineWorkspace } from "../_components/pipeline-workspace";

export default async function PipelineDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PipelineWorkspace pipelineId={id} />;
}
