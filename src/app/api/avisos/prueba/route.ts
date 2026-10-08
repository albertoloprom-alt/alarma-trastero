import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { notifyAll } from "@/lib/alarm";
import { isAllowedEmail } from "@/lib/members";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  const { data } = await getCurrentUser();
  if (!data.user || !isAllowedEmail(data.user.email)) return NextResponse.json({ sent: 0 }, { status: 401 });
  const sent = await notifyAll(
    createAdminClient(),
    { title: "Alarma Trastero", body: "Avisos activados. Te avisaremos al instante si pasa algo en el trastero.", tag: "prueba" },
    data.user.id,
  );
  return NextResponse.json({ sent });
}
