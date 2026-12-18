import type { Repositories } from "@acc/contracts";
import { authEnabled } from "@/lib/supabase/config";
import { repositories as demo } from "@/mocks/repositories";
import { supabaseRepositories } from "./supabase/repositories";

/**
 * The one place that decides where data comes from. Signed-in (Supabase configured) reads and
 * writes the real database as that user. Otherwise it is the labelled demo.
 */
export const repositories: Repositories = authEnabled ? supabaseRepositories : demo;
