import type { Metadata } from "next";
import { ComposeScreen } from "@/features/compose/compose-screen";

export const metadata: Metadata = { title: "Write a post" };

export default function Page() {
  return <ComposeScreen />;
}
