import { checkPin, errorResponse, json, rpcFailure, supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

/** Admin queue controls: skip the current turn, or clear the whole line. */
export async function POST(req: Request) {
  try {
    const { pin, action, event } = await req.json();
    if (!(await checkPin(pin))) return json({ error: "קוד שגוי" }, 401);
    if (action !== "skip" && action !== "clear") return json({ error: "פעולה לא מוכרת" }, 400);
    const { data, error } = await supabaseAdmin().rpc("admin_queue_do", { p_pin: pin, p_action: action, p_event: Number.isInteger(event) && event > 0 ? event : 1 });
    const fail = rpcFailure(error, data);
    if (fail) return json({ error: fail.error }, fail.status);
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
