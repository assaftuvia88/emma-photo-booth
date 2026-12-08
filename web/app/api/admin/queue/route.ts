import { checkPin, errorResponse, json, rpcError, supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

/** Admin queue controls: skip the current turn, or clear the whole line. */
export async function POST(req: Request) {
  try {
    const { pin, action } = await req.json();
    if (!(await checkPin(pin))) return json({ error: "קוד שגוי" }, 401);
    if (action !== "skip" && action !== "clear") return json({ error: "פעולה לא מוכרת" }, 400);
    const { error } = await supabaseAdmin().rpc("admin_queue_action", { p_pin: pin, p_action: action });
    if (error) { const r = rpcError(error.message); return json({ error: r.error }, r.status); }
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
