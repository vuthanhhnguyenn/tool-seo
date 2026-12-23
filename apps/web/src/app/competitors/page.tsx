import { Shell } from "../_components/ui";
import { CompetitorDashboard } from "./_components/competitor-dashboard";

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<{ run?: string; job?: string }> }) {
  const { run, job } = await searchParams;
  return (
    <Shell title="Nghiên cứu đối thủ" description="Xem các trang đang xếp hạng và tìm ý mà bài của mình cần có.">
      <CompetitorDashboard initialRunId={Number(run) || null} initialJobId={job ?? null} />
    </Shell>
  );
}
