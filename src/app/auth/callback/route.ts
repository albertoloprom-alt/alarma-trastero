import { NextResponse } from "next/server";
import { isAllowedEmail } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const handoff = searchParams.get("h");
  const flowId = searchParams.get("sb_flow_id");

  if (code) {
    // Inicio de sesión lanzado desde la app del icono (iPhone): la ventana de Google deja el código para la app.
    if (handoff && /^[0-9a-f]{32,128}$/.test(handoff)) {
      const supabase = await createClient();
      const { error } = await supabase.rpc("put_auth_handoff", { p_nonce: handoff, p_code: code, p_flow_id: flowId });
      return NextResponse.redirect(`${origin}/login/listo${error ? "?error=1" : ""}`);
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (!isAllowedEmail(data.user?.email)) {
        await supabase.auth.signOut();
        return NextResponse.redirect(`${origin}/login?error=unauthorized`);
      }
      return NextResponse.redirect(`${origin}/inicio`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
