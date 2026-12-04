import Link from "next/link";

export const button = "rounded border px-3 py-1 text-sm disabled:opacity-50";
export const field = "rounded border bg-transparent px-2 py-1 text-sm";

export function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6">
      <nav className="flex gap-4 text-sm underline">
        <Link href="/">Trang chính</Link>
        <Link href="/data">Dữ liệu</Link>
        <Link href="/research">Nghiên cứu từ khóa</Link>
        <Link href="/competitors">Nghiên cứu đối thủ</Link>
      </nav>
      <h1 className="text-xl font-semibold">{title}</h1>
      {children}
    </main>
  );
}

export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded border p-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <p role="alert" className="text-sm text-red-600">
      {message}{" "}
      {retry && (
        <button type="button" onClick={retry} className={button}>
          Thử lại
        </button>
      )}
    </p>
  );
}
