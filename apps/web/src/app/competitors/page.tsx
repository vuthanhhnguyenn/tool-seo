import { CompetitorDashboard } from "./_components/competitor-dashboard";

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<{ run?: string; job?: string }> }) {
  const { run, job } = await searchParams;
  return (
    <main className="h-full w-full">
      <CompetitorDashboard initialRunId={Number(run) || null} initialJobId={job ?? null} />
    </main>
  );
}
