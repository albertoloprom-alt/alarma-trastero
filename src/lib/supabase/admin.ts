import { createClient } from "@supabase/supabase-js";

/**
 * Cliente de servidor con la clave secreta: salta las reglas de acceso (RLS).
 * Solo para el reloj (precios, plan, cargador y avisos) y para acciones de miembros ya comprobados.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw new Error("Falta SUPABASE_SECRET_KEY en Vercel.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
