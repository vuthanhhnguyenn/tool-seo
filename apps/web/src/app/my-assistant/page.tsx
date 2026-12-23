import type { Metadata } from "next";
import { MyAssistant } from "./_components/my-assistant";

export const metadata: Metadata = { title: "Trợ lý riêng" };

export default function MyAssistantPage() {
  return <MyAssistant />;
}
