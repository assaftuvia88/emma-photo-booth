import { BUCKET } from "@/lib/supabase";
import { checkPin, errorResponse, hasServiceKey, json, rpcError, supabaseAdmin } from "@/lib/supabaseAdmin";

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
    return errorResponse(e);
  }
}

/** Deletes the DB row and every file under sessions/<id>/ in Storage. */
export async function DELETE(req: Request) {
  try {
    const { pin, id } = await req.json();
    if (!(await checkPin(pin))) return json({ error: "קוד שגוי" }, 401);
    if (typeof id !== "string" || !ID.test(id)) return json({ error: "מזהה תמונה לא תקין" }, 400);
    const sb = supabaseAdmin();
    const folder = `sessions/${id}`;
    // Every blessing re-stamp adds a file, so page through the folder until it is empty.
    // Files are removed as we go, so each round lists from offset 0 again.
    // Storage cleanup needs the optional service key; without it the files simply stay (harmless).
    for (let round = 0; hasServiceKey() && round < 50; round++) {
      const { data: files, error: listErr } = await sb.storage.from(BUCKET).list(folder, { limit: 1000 });
      if (listErr) return json({ error: listErr.message }, 400);
      if (!files?.length) break;
      const { error } = await sb.storage.from(BUCKET).remove(files.map((f) => `${folder}/${f.name}`));
      if (error) return json({ error: error.message }, 400);
      if (files.length < 1000) break;
    }
    const { error } = await sb.rpc("admin_delete_session", { p_pin: pin, p_id: id });
    if (error) { const r = rpcError(error.message); return json({ error: r.error }, r.status); }
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
