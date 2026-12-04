import { Shell } from "../../_components/ui";
import { RunView } from "./_components/run-view";

export default async function RunPage({ params }: PageProps<"/research/[id]">) {
  const { id } = await params;
  return (
    <Shell title={`Lượt nghiên cứu #${id}`}>
      <RunView runId={Number(id)} />
    </Shell>
  );
}
