import { checkPin, json, supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

/** Admin queue controls: skip the current turn, or clear the whole line. */
export async function POST(req: Request) {
  try {
    const { pin, action } = await req.json();
    if (!(await checkPin(pin))) return json({ error: "קוד שגוי" }, 401);
    const sb = supabaseAdmin();
    const now = new Date().toISOString();
    if (action === "skip") {
      const { error } = await sb.from("booth_queue").update({ status: "skipped", finished_at: now }).in("status", ["active", "shooting"]);
      if (error) return json({ error: error.message }, 400);
    } else if (action === "clear") {
      const { error } = await sb.from("booth_queue").update({ status: "left", finished_at: now }).in("status", ["waiting", "active", "shooting"]);
      if (error) return json({ error: error.message }, 400);
    } else {
      return json({ error: "פעולה לא מוכרת" }, 400);
    }
    await sb.rpc("queue_tick");
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}
