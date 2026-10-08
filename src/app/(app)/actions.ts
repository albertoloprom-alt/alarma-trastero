"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { newDeviceKey } from "@/lib/alarm";
import { isAllowedEmail, shortName } from "@/lib/members";
import { createAdminClient } from "@/lib/supabase/admin";

async function member() {
  const { data } = await getCurrentUser();
  if (!data.user || !isAllowedEmail(data.user.email)) throw new Error("No autorizado");
  return data.user;
}

const ACTIONS = ["arm", "disarm", "siren_off", "siren_test", "snapshot", "sim_door", "sim_motion", "sim_tamper", "sim_power"] as const;
export type Action = (typeof ACTIONS)[number];

/** Envía una orden a la Raspberry Pi (la recoge en su siguiente sincronización, en unos segundos). */
export async function sendCommand(action: Action) {
  const user = await member();
  if (!ACTIONS.includes(action)) throw new Error("Orden no válida");
  const db = createAdminClient();
  const { error } = await db.from("alarm_commands").insert({ action, created_by: shortName(user.email) });
  if (error) return { ok: false };
  revalidatePath("/inicio");
  return { ok: true };
}

export async function saveSettings(formData: FormData) {
  const user = await member();
  const n = (k: string) => Math.round(Number(formData.get(k)));
  const s = {
    exit_delay: n("exit_delay"),
    entry_delay: n("entry_delay"),
    siren_seconds: n("siren_seconds"),
    siren_enabled: formData.get("siren_enabled") === "on",
    notify_door_disarmed: formData.get("notify_door_disarmed") === "on",
  };
  if (![s.exit_delay, s.entry_delay].every((v) => v >= 0 && v <= 300) || !(s.siren_seconds >= 0 && s.siren_seconds <= 900)) {
    return { error: "Revisa los valores." };
  }
  const db = createAdminClient();
  await db.from("alarm_settings").update({ ...s, updated_at: new Date().toISOString(), updated_by: shortName(user.email) }).eq("id", 1);
  revalidatePath("/", "layout");
  return { error: null };
}

/** Crea una clave nueva para la Raspberry Pi (la anterior deja de valer). Solo se muestra una vez. */
export async function generateDeviceKey() {
  await member();
  const { key, hash } = newDeviceKey();
  const db = createAdminClient();
  await db.from("app_secrets").upsert({ name: "alarm_device_key_hash", value: hash }, { onConflict: "name" });
  revalidatePath("/ajustes");
  return key;
}
