/**
 * Sign-in is on only when Supabase is configured. Without these two variables the app
 * runs as the public demo, exactly as release 1 did.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export const authEnabled = SUPABASE_URL !== "" && SUPABASE_KEY !== "";

/** True for the public demo: simulated data, labelled as such. False with real data. */
export const isDemo = !authEnabled;

/** Only same-site paths are allowed after sign-in, so a link cannot send people elsewhere. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/";
  }
  return value;
}
