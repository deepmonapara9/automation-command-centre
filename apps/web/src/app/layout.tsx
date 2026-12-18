import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { authEnabled } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: { default: "Automation Command Centre", template: "%s · Automation Command Centre" },
  description:
    "Create, run, monitor and control AI automations from one interface. Interactive prototype running on labelled demo data.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let userEmail: string | null = null;
  if (authEnabled) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    userEmail = data.user?.email ?? null;
  }

  return (
    <html lang="en" className={GeistMono.variable}>
      <body>
        <AppShell userEmail={userEmail}>{children}</AppShell>
      </body>
    </html>
  );
}
