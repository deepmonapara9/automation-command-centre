import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/features/auth/login-form";
import { authEnabled } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <LoginForm enabled={authEnabled} />
    </Suspense>
  );
}
