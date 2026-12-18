import type { Metadata } from "next";
import { ExecutionsScreen } from "@/features/executions/executions-screen";

export const metadata: Metadata = { title: "Executions" };

export default function Page() {
  return <ExecutionsScreen />;
}
