/**
 * Server-only Supabase client. Imported only by app/api/** route handlers.
 * Uses the service role when SUPABASE_SERVICE_ROLE_KEY is set; otherwise the public (anon) key —
 * every admin action is a PIN-checked SECURITY DEFINER RPC (schema §10), so the key is optional.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

let admin: SupabaseClient | null = null;

/** True when the optional service-role key is configured (enables Storage cleanup on delete). */
export const hasServiceKey = () => !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Hebrew message for errors raised by the admin RPCs. */
export function rpcError(message: string): { error: string; status: number } {
  if (message.includes("bad_pin")) return { error: "קוד שגוי", status: 401 };
  if (message.includes("pin_locked")) return { error: "יותר מדי ניסיונות שגויים. נסו שוב בעוד כמה דקות", status: 429 };
  if (message.includes("bad_new_pin")) return { error: "קוד PIN חייב להכיל 4–12 ספרות", status: 400 };
  return { error: message, status: 400 };
}

/**
 * The admin RPCs answer a wrong / locked PIN with {"error": "bad_pin" | "pin_locked"} instead of raising
 * (a raise would roll back the wrong-PIN counter). Returns the mapped error, or null when the call succeeded.
 */
export function rpcFailure(error: { message: string } | null, data: unknown): { error: string; status: number } | null {
  if (error) return rpcError(error.message);
  if (data && typeof data === "object" && !Array.isArray(data) && typeof (data as { error?: unknown }).error === "string")
    return rpcError((data as { error: string }).error);
  return null;
}

export function supabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") throw new Error("supabaseAdmin זמין רק בצד השרת");
  if (!admin) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("חסרים משתני הסביבה של Supabase בשרת");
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

/** Thrown by checkPin while too many wrong PINs have locked the admin (answered with HTTP 429). */
export class PinLockedError extends Error {
  constructor() { super("יותר מדי ניסיונות שגויים. נסו שוב בעוד כמה דקות"); }
}

/**
 * Verifies the admin PIN. Preferred path: the admin_check_pin() RPC, which counts wrong PINs in the
 * database (shared by every serverless instance) and locks all checks for 5 min after 10 misses.
 * Falls back to a direct constant-time compare only if that function is not installed yet.
 * Every wrong guess is slowed down (≥600 ms). Throws PinLockedError while locked.
 */
export async function checkPin(pin: unknown): Promise<boolean> {
  if (typeof pin !== "string" || pin.length === 0 || pin.length > 64) {
    await sleep(600);
    return false;
  }
  const sb = supabaseAdmin();
  const r = await sb.rpc("admin_check_pin", { p_pin: pin });
  if (!r.error) {
    if (r.data === "ok") return true;
    await sleep(600);
    if (r.data === "locked") throw new PinLockedError();
    return false;
  }
  if (!hasServiceKey() || (r.error.code !== "PGRST202" && r.error.code !== "42883")) throw new Error(r.error.message);
  // legacy database without admin_check_pin(): re-run supabase/schema.sql to enable the lockout
  const { data, error } = await sb.from("booth_secrets").select("admin_pin").eq("id", 1).single();
  if (error || !data) throw new Error(error?.message ?? "חסרה שורת booth_secrets: יש להריץ את supabase/schema.sql");
  const ok = typeof data.admin_pin === "string" && safeEqual(data.admin_pin, pin);
  if (!ok) await sleep(600);
  return ok;
}

/** Error response for a route's catch block: 429 while the PIN is locked, otherwise 500. */
export function errorResponse(e: unknown, extra: Record<string, unknown> = {}) {
  const locked = e instanceof PinLockedError;
  return json({ ...extra, error: e instanceof Error ? e.message : String(e) }, locked ? 429 : 500);
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}
