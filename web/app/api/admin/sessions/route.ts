import { BUCKET } from "@/lib/supabase";
import { checkPin, json, supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const ID = /^[A-Za-z0-9_-]{8}$/;

/** Admin list of all sessions. */
export async function PUT(req: Request) {
  try {
    const { pin } = await req.json();
    if (!(await checkPin(pin))) return json({ error: "קוד שגוי" }, 401);
    const { data, error } = await supabaseAdmin()
      .from("photo_sessions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (error) return json({ error: error.message }, 400);
    return json({ sessions: data });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}

/** Deletes the DB row and every file under sessions/<id>/ in Storage. */
export async function DELETE(req: Request) {
  try {
    const { pin, id } = await req.json();
    if (!(await checkPin(pin))) return json({ error: "קוד שגוי" }, 401);
    if (typeof id !== "string" || !ID.test(id)) return json({ error: "bad id" }, 400);
    const sb = supabaseAdmin();
    const folder = `sessions/${id}`;
    const { data: files } = await sb.storage.from(BUCKET).list(folder, { limit: 100 });
    if (files?.length) {
      const { error } = await sb.storage.from(BUCKET).remove(files.map((f) => `${folder}/${f.name}`));
      if (error) return json({ error: error.message }, 400);
    }
    const { error } = await sb.from("photo_sessions").delete().eq("id", id);
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}
