import type { Metadata } from "next";
import { CreateAutomation } from "@/features/automations/create-automation";

export const metadata: Metadata = { title: "New automation" };

export default function Page() {
  return <CreateAutomation />;
}
