export const button = "btn";
export const primary = "btn btn-primary";
export const field = "field";

export function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6">
      <h1 className="text-xl font-semibold">{title}</h1>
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
