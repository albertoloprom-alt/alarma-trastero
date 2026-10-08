# Alarma Trastero

App para armar y desarmar la alarma del trastero, ver la cámara y recibir avisos. Mismo stack que Carga Kia
VBI: Next.js 15, Supabase y Vercel. Usa el mismo proyecto de Supabase, que comparte el login, los miembros
y `app_secrets`.

- `src/`: la app web.
- `supabase/migrations/`: tablas `alarm_*`, función `alarm_device_sync` y tarea de vigilancia.
- `pi/`: programa de la Raspberry Pi, con instalación y esquema de conexiones (ver `pi/README.md`).

Variables en Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
y `ALLOWED_EMAILS` (las mismas que Carga Kia VBI), más `APP_URL=https://alarma-trastero.vercel.app`.
