export const button = "btn";
export const primary = "btn btn-primary";
export const field = "field";
export function Spinner({ label = "Đang xử lý…" }: { label?: string }) { return <span role="status" className="inline-flex items-center gap-1"><span className="spinner" aria-hidden="true" /> <span className="sr-only">{label}</span></span>; }

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-semibold leading-tight">{title}</h1>
        {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({
  number,
  title,
  children,
}: {
  number?: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        {number !== undefined && <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-xs text-white">{number}</span>}
        {title}
      </h2>
      {children}
    </section>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-1 text-center text-muted">
      <p className="font-medium text-text">{title}</p>
      {description && <p className="text-sm">{description}</p>}
    </div>
  );
}

export function Shell({ title, description, actions, children }: { title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 md:p-8">
      <PageHeader title={title} description={description} actions={actions} />
      {children}
    </main>
  );
}

export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-3">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <p role="alert" className="text-sm text-danger">
      {message}{" "}
      {retry && (
        <button type="button" onClick={retry} className={button}>
          Thử lại
        </button>
      )}
    </p>
  );
}
