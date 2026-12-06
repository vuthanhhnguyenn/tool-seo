import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import { Sidebar } from "./_components/sidebar";
import "./globals.css";

// hupuna.com uses a Vietnamese build of Poppins; Be Vietnam Pro is the closest Google font with full accents.
const sans = Be_Vietnam_Pro({ subsets: ["latin", "vietnamese"], weight: ["400", "500", "600"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Tool SEO nội bộ",
  description: "Công cụ hỗ trợ viết bài chuẩn SEO",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={`h-full antialiased ${sans.variable}`}>
      <body className="flex min-h-full">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </body>
    </html>
  );
}
