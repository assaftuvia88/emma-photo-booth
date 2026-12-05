/** Server-only Supabase client (service role). Imported only by app/api/** route handlers. */
import { createHash, timingSafeEqual } from "node:crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

let admin: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") throw new Error("supabaseAdmin זמין רק בצד השרת");
  if (!admin) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("חסרים משתני הסביבה NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY בשרת");
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return admin;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Constant-time string comparison: both sides are hashed first, so the buffers always have equal length. */
function safeEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a, "utf8").digest();
  const db = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, db);
}

/** Verifies the admin PIN against booth_secrets (constant-time). Slows down wrong guesses (≥600 ms). */
export async function checkPin(pin: unknown): Promise<boolean> {
  if (typeof pin !== "string" || pin.length === 0 || pin.length > 64) {
    await sleep(600);
    return false;
  }
  const { data, error } = await supabaseAdmin().from("booth_secrets").select("admin_pin").eq("id", 1).single();
  if (error || !data) throw new Error(error?.message ?? "חסרה שורת booth_secrets: יש להריץ את supabase/schema.sql");
  const ok = typeof data.admin_pin === "string" && safeEqual(data.admin_pin, pin);
  if (!ok) await sleep(600);
  return ok;
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}
