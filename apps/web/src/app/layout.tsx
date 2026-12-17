import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppShell } from "@/components/app-shell";

export const metadata: Metadata = {
  title: { default: "Automation Command Centre", template: "%s · Automation Command Centre" },
  description:
    "Create, run, monitor and control AI automations from one interface. Interactive prototype running on labelled demo data.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistMono.variable}>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
