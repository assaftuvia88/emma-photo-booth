import { checkPin, errorResponse, json } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { pin } = await req.json();
    return (await checkPin(pin)) ? json({ ok: true }) : json({ ok: false, error: "קוד שגוי" }, 401);
  } catch (e) {
    return errorResponse(e, { ok: false });
  }
}
