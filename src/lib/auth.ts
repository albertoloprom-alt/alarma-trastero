import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email?: string;
  user_metadata: Record<string, unknown>;
};

/**
 * Usuario de la sesión actual, leído del token firmado (sin preguntar al servidor de Supabase).
 * Se calcula una sola vez por página aunque lo pidan el layout y la página a la vez.
 */
export const getCurrentUser = cache(async (): Promise<{ data: { user: CurrentUser | null } }> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  const user = c
    ? {
        id: String(c.sub),
        email: typeof c.email === "string" ? c.email : undefined,
        user_metadata: (c.user_metadata as Record<string, unknown> | undefined) ?? {},
      }
    : null;
  return { data: { user } };
});
