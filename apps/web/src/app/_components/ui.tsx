export const button = "btn";
export const primary = "btn btn-primary";
export const field = "field";
export function Spinner({ label = "Đang xử lý…" }: { label?: string }) { return <span role="status" className="inline-flex items-center gap-1"><span className="spinner" aria-hidden="true" /> <span className="sr-only">{label}</span></span>; }

export function TaskLoading({ label, detail, progress }: { label: string; detail?: string; progress?: number }) {
  const value = progress === undefined ? undefined : Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <div className="task-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="task-loading-icon" aria-hidden="true">
        <span className="spinner" />
      </span>
      <div className="task-loading-content">
        <div className="task-loading-heading">
          <span className="task-loading-label">{label}</span>
          {value !== undefined && <span className="task-loading-value">{value}%</span>}
        </div>
        {detail && <p className="task-loading-detail">{detail}</p>}
        <div className="task-loading-track" aria-hidden="true">
          <span
            className={value === undefined ? "task-loading-fill task-loading-indeterminate" : "task-loading-fill"}
            style={value === undefined ? undefined : { width: `${value}%` }}
          />
        </div>
      </div>
    </div>
  );
}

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
      <div className="min-w-0 flex-1">
        <h1 className="text-[22px] font-semibold leading-tight text-text">{title}</h1>
        {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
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
    <main className="page-shell mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <PageHeader title={title} description={description} actions={actions} />
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
    </main>
  );
}

export function Pagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
}) {
  const pageCount = Math.ceil(total / pageSize);
  if (pageCount < 2 && !onPageSizeChange) return null;
  const pageSizes = [...new Set([10, pageSize, 20, 50])].sort((a, b) => a - b);

  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-sm">
      <span className="text-muted">{pageCount === 0 ? "0 kết quả" : `Trang ${page + 1}/${pageCount} · ${total.toLocaleString("vi-VN")} kết quả`}</span>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <label className="flex items-center gap-2 text-xs text-muted">
            Số dòng/trang
            <select
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-text"
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              aria-label="Số dòng mỗi trang"
            >
              {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        )}
        {pageCount >= 2 && <>
          <button type="button" className="btn" disabled={page === 0} onClick={() => onPageChange(page - 1)}>
            Trước
          </button>
          <button type="button" className="btn" disabled={page + 1 >= pageCount} onClick={() => onPageChange(page + 1)}>
            Sau
          </button>
        </>}
      </div>
    </nav>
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
