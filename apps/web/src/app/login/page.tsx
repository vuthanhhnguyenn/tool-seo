import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-page p-6">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface ">
        <div className="border-b border-line px-8 py-7">
          <p className="text-2xl font-semibold tracking-tight">
            Hupuna <span className="font-normal not-italic text-muted">SEO</span>
          </p>
          <p className="mt-1 text-sm text-muted">Công cụ SEO nội bộ cho team marketing</p>
        </div>
        <div className="px-8 py-8">
          <h1 className="mb-6 text-xl font-semibold text-text">Đăng nhập</h1>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
