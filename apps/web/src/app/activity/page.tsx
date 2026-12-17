import type { Metadata } from "next";
import { ActivityScreen } from "@/features/activity/activity-screen";

export const metadata: Metadata = { title: "Activity" };

export default function Page() {
  return <ActivityScreen />;
}
