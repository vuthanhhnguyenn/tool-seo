import type { Metadata } from "next";
import { Lexend, Plus_Jakarta_Sans } from "next/font/google";
import { Assistant } from "./_components/assistant/assistant";
import { Sidebar } from "./_components/sidebar";
import "./globals.css";

const display = Lexend({ subsets: ["latin", "vietnamese"], weight: "600", variable: "--font-display" });
const sans = Plus_Jakarta_Sans({ subsets: ["latin", "vietnamese"], weight: ["400", "500", "600"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Tool SEO nội bộ",
  description: "Công cụ hỗ trợ viết bài chuẩn SEO",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={`h-full antialiased ${display.variable} ${sans.variable}`}>
      <body className="flex min-h-full flex-col md:flex-row">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        <Assistant />
      </body>
    </html>
  );
}
