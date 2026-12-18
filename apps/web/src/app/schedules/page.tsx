import type { Metadata } from "next";
import { SchedulesScreen } from "@/features/schedules/schedules-screen";

export const metadata: Metadata = { title: "Schedules" };

export default function Page() {
  return <SchedulesScreen />;
}
