import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authEnabled, safeNext } from "@/lib/supabase/config";

/** The magic link lands here. It trades the one-time code for a session cookie. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNext(searchParams.get("next"));
  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(reason)}`);

  if (!authEnabled) return fail("Sign-in is not configured.");

  const code = searchParams.get("code");
  if (!code) return fail("That sign-in link is missing its code. Request a new one.");

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return fail("That sign-in link has expired or was already used. Request a new one.");
  }
  return NextResponse.redirect(`${origin}${next}`);
}
