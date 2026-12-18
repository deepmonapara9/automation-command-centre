import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authEnabled } from "@/lib/supabase/config";

export async function POST(request: NextRequest) {
  if (authEnabled) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  // 303 turns the POST into a GET of the login page.
  return NextResponse.redirect(new URL("/login", request.nextUrl.origin), { status: 303 });
}
