import type { Metadata } from "next";
import { AutomationsList } from "@/features/automations/automations-list";

export const metadata: Metadata = { title: "Automations" };

export default function Page() {
  return <AutomationsList />;
}
