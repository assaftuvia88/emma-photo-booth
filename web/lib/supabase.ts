import { createClient, SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

const MISSING_ENV = "חסרים משתני הסביבה NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY";

/** The Hebrew error to show when the public Supabase env vars are missing, otherwise null (pure, no client). */
export function supabaseEnvError(): string | null {
  return process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ? null : MISSING_ENV;
}

/** Browser client (anon / publishable key). Created lazily so builds work without env vars. */
export function supabase(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error(MISSING_ENV);
    client = createClient(url, key, {
      auth: { persistSession: false },
      realtime: { params: { eventsPerSecond: 10 } },
    });
  }
  return client;
}

export const BUCKET = "booth-media";
