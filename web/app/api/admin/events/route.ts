import { checkPin, errorResponse, json, rpcFailure, supabaseAdmin } from "@/lib/supabaseAdmin";
import { SLUG_RE } from "@/lib/eventPaths";

export const dynamic = "force-dynamic";

/** Events: create a new one (a copy of another event's settings) or archive / restore one. */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!(await checkPin(body.pin))) return json({ error: "קוד שגוי" }, 401);
    const sb = supabaseAdmin();
    if (body.action === "create") {
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
      const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
      if (!name) return json({ error: "כתבו שם לאירוע" }, 400);
      if (!SLUG_RE.test(slug)) return json({ error: "כתובת לא תקינה: אותיות באנגלית קטנות, ספרות ומקף (2–40 תווים)" }, 400);
      const copyFrom = Number.isInteger(body.copy_from) && body.copy_from > 0 ? body.copy_from : 1;
      const { data, error } = await sb.rpc("admin_event_create", { p_pin: body.pin, p_name: name, p_slug: slug, p_copy_from: copyFrom });
      if (error?.message?.includes("slug_taken")) return json({ error: "הכתובת הזו כבר תפוסה, בחרו אחרת" }, 409);
      const fail = rpcFailure(error, data);
      if (fail) return json({ error: fail.error }, fail.status);
      return json({ ok: true, event: data });
    }
    if (body.action === "archive") {
      if (!Number.isInteger(body.event) || body.event < 1) return json({ error: "אירוע לא תקין" }, 400);
      const { data, error } = await sb.rpc("admin_event_archive", { p_pin: body.pin, p_event: body.event, p_archived: body.archived !== false });
      const fail = rpcFailure(error, data);
      if (fail) return json({ error: fail.error }, fail.status);
      return json({ ok: true });
    }
    return json({ error: "פעולה לא מוכרת" }, 400);
  } catch (e) {
    return errorResponse(e);
  }
}
