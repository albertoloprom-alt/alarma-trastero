/** Correos con acceso (variable ALLOWED_EMAILS en Vercel, separados por comas). */
export function allowedEmails() {
  return (process.env.ALLOWED_EMAILS ?? "albertoloprom@gmail.com,veronicabonetivars@gmail.com")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedEmail(email?: string | null) {
  return !!email && allowedEmails().includes(email.toLowerCase());
}

/** Nombre corto para mostrar quién hizo algo. */
export function shortName(email?: string | null) {
  if (!email) return "";
  if (email.toLowerCase().startsWith("albertoloprom")) return "Alberto";
  if (email.toLowerCase().startsWith("veronica")) return "Verónica";
  return email.split("@")[0];
}
