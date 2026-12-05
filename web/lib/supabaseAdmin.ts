/** Server-only Supabase client (service role). Imported only by app/api/** route handlers. */
import { createClient, SupabaseClient } from "@supabase/supabase-js";

let admin: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") throw new Error("supabaseAdmin is server-only");
  if (!admin) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return admin;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Verifies the admin PIN against booth_secrets. Slows down wrong guesses. */
export async function checkPin(pin: unknown): Promise<boolean> {
  if (typeof pin !== "string" || pin.length === 0 || pin.length > 64) {
    await sleep(600);
    return false;
  }
  const { data, error } = await supabaseAdmin().from("booth_secrets").select("admin_pin").eq("id", 1).single();
  if (error || !data) throw new Error(error?.message ?? "booth_secrets row missing");
  const ok = data.admin_pin === pin;
  if (!ok) await sleep(600);
  return ok;
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}
