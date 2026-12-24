import type { Metadata } from "next";
import { Lexend, Plus_Jakarta_Sans } from "next/font/google";
import { Assistant } from "./_components/assistant/assistant";
import { ClaudeGate } from "./_components/claude-gate";
import { ProductQuestions } from "./_components/product-questions";
import { Sidebar } from "./_components/sidebar";
import "./globals.css";

const display = Lexend({ subsets: ["latin", "vietnamese"], weight: "600", variable: "--font-display" });
const sans = Plus_Jakarta_Sans({ subsets: ["latin", "vietnamese"], weight: ["400", "500", "600"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Tool SEO nội bộ",
  description: "Công cụ hỗ trợ viết bài chuẩn SEO",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("hupuna-theme");if(t==="dark"){document.documentElement.dataset.theme="dark";}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" suppressHydrationWarning className={`h-full antialiased ${display.variable} ${sans.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col lg:flex-row">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        <Assistant />
        <ProductQuestions />
        <ClaudeGate />
      </body>
    </html>
  );
}
