# Prompt: Alarma Trastero

Adjunta a la nueva conversación el fichero `alarma-trastero.zip`, que tiene el código ya hecho, y copia todo lo que hay debajo de la línea.

---

Quiero terminar y publicar **Alarma Trastero**: una alarma casera para **mi trastero**, que tiene enchufe de 230 V y wifi. La forman una **Raspberry Pi con sensores cableados**, una sirena, una cámara wifi y una **web app** para armar y desarmar la alarma, ver la cámara y recibir avisos en el móvil.

Te adjunto `alarma-trastero.zip` con la primera versión del código, que ya está escrita: la app, el programa de la Pi, la migración SQL y las pruebas. Parte de ese código. No lo rehagas desde cero salvo que encuentres errores.

Respóndeme en español, con tono directo y sin florituras. Pregunta si algo no está claro.

## Estado actual
- **Base de datos: hecha.** La migración `supabase/migrations/0001_alarma.sql` ya está aplicada en Supabase, en el proyecto **carga-vbi** (ref `iobnselaxkyccjcuvqpn`), que comparto con mi app *Carga Kia VBI*. Se usa ese proyecto porque el plan gratuito solo permite 2 proyectos.
  - Comparte: el login con Google, `public.is_member()` y la tabla `app_secrets` (claves `cron`, `vapid_public` y `vapid_private`).
  - Ya existen: las tablas `alarm_*`, el bucket privado `alarm-media`, la función `alarm_device_sync` y la tarea pg_cron `alarma-vigilancia`, que cada minuto llama a `https://alarma-trastero.vercel.app/api/vigilancia`.
  - La sincronización de la Pi está probada en SQL dentro de una transacción que se deshizo: entrega bien las órdenes y los ajustes.
- **Pendiente:** crear el repositorio GitHub privado `albertoloprom-alt/alarma-trastero`, subir el código, crear el proyecto Vercel `alarma-trastero` y comprobar la compilación en CI.
  - Variables de Vercel: las mismas que Carga Kia VBI (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `ALLOWED_EMAILS`) y además `APP_URL=https://alarma-trastero.vercel.app`.
  - En Supabase Auth hay que añadir `https://alarma-trastero.vercel.app/**` a las URLs de redirección.
- **Pruebas:** las de Python (`cd pi && python -m unittest test_alarma.py`, 10 pruebas) pasan. La app no se ha podido compilar todavía porque no había `node_modules`; hay que comprobarla en CI o en Vercel.

## Arquitectura
- **App:** Next.js 15 (App Router, server actions), Tailwind v4, @supabase/ssr y Vercel. Es el mismo sistema de diseño que Carga Kia VBI y Cerebro ALR (tarjetas `panel`, botones `btn` y `btn-soft`, tipografía Plus Jakarta Sans, móvil primero, zonas táctiles de 44 px) pero con tema **granate**:
  - Claro: fondo `#fbf3f2` y acento `#9f1239`.
  - Oscuro: fondo `#1a0a0e` y acento `#fb7185`.
  - Icono: escudo blanco con cerradura sobre degradado granate.
- **Usuarios:** login con Google para `albertoloprom@gmail.com` y `veronicabonetivars@gmail.com`.
- **Raspberry Pi → Supabase:** cada 3 s la Pi llama por RPC a `alarm_device_sync(p_key, p_state)` con la clave publishable. La función es `security definer` y valida la huella SHA-256 de la clave del dispositivo, que está en `app_secrets.alarm_device_key_hash`.
  - La Pi envía: el modo, los sensores, la sirena, la batería, la versión, si está en simulación y las confirmaciones de órdenes.
  - Recibe: las órdenes pendientes y los ajustes.
  - Como es la Pi la que se conecta hacia fuera, no hace falta abrir puertos del router.
- **Raspberry Pi → Vercel:** los eventos con fotos y vídeo van a `POST /api/device/event`, en formato multipart y con la cabecera `x-device-key`. Ese endpoint guarda los ficheros en `alarm-media`, inserta el evento y, si es importante, envía un aviso push con la foto.
- **Vigilancia:** `/api/vigilancia`, llamada por pg_cron con la cabecera `x-cron-secret`, avisa si la Pi lleva 3 minutos o más sin conectar y avisa de nuevo cuando vuelve.
- **Avisos web push:** con VAPID propio (`src/lib/webpush.ts`) y la tabla `alarm_push_subscriptions`, separada de la de Carga Kia VBI.

## Tablas
| Tabla | Contenido |
|---|---|
| `alarm_state` | Fila única: `mode` (disarmed, arming, armed, entry o alarm), `mode_since`, `changed_by`, `sensors` (jsonb con `door` open/closed, `motion` y `tamper`), `siren_on`, `on_battery`, `battery_pct`, `last_seen`, `device_version`, `simulated`, `offline_notified_at` y `last_media`. |
| `alarm_commands` | Órdenes: arm, disarm, siren_off, siren_test, snapshot, sim_door, sim_motion, sim_tamper y sim_power, con `created_by`, `delivered_at`, `done_at` y `result`. |
| `alarm_events` | `at`, `kind`, `detail`, `by` y `media text[]`. |
| `alarm_settings` | `exit_delay` 30 s, `entry_delay` 20 s, `siren_seconds` 180, `siren_enabled` y `notify_door_disarmed`. |
| `alarm_push_subscriptions` | Suscripciones a los avisos de esta app. |

RLS: los miembros pueden leer. Las escrituras de la app se hacen con el cliente admin desde server actions.

## Pantallas
- **/inicio:**
  - Tarjeta de estado con un color por modo; en ALARMA parpadea, respetando `prefers-reduced-motion`.
  - Botón grande **Armar/Desarmar**, desactivado si la puerta está abierta y con el texto «enviando al trastero…» mientras la Pi no ha recibido la orden.
  - **Parar sirena** cuando suena.
  - Aviso si la Pi no está conectada (más de 30 s sin señal).
  - Sensores: puerta, movimiento, sabotaje y corriente/batería.
  - Última foto con botón «Hacer foto» y últimos eventos.
  - La página se refresca sola cada 4 s.
- **/historial:** eventos por día con sus fotos y vídeos, mediante enlaces firmados.
- **/ajustes:**
  - Tiempos de salida, entrada y sirena; sirena activada o no; avisar al abrir la puerta estando desarmada.
  - Activar avisos en el móvil.
  - Estado del equipo, «Probar sirena (2 s)» y «Hacer foto».
  - Simulador, visible solo si la Pi está en modo simulación.
  - Datos para configurar la Pi y botón para crear la clave del dispositivo. La clave se muestra una sola vez y en la base de datos solo se guarda su huella.

## Programa de la Pi (`pi/alarma.py`, Python 3)
- **Sensores:** usa gpiozero. Puerta en GPIO17, PIR en GPIO27 y tamper en GPIO22, todos en **lazo NC a GND con pull-up**, de modo que un cable cortado se lee como lazo abierto y dispara. La sirena va por el relé en GPIO23, activo a nivel bajo.
- **Estados:**
  - Desarmada → Armando (tiempo de salida) → Armada.
  - Puerta abierta con la alarma armada → Entrada (tiempo para desarmar) → Alarma.
  - Movimiento con la alarma armada → Alarma inmediata.
  - Sabotaje con la alarma armada → Alarma. Con la alarma desarmada solo genera un aviso.
  - La sirena suena el tiempo configurado; como mucho 3 ciclos.
- **Cámara:** con ffmpeg sobre RTSP (Tapo), toma una ráfaga de 3 fotos y un vídeo de 20 s.
- **SAI Waveshare UPS HAT (B):** se lee el INA219 en I2C 0x42 para saber el % de batería y detectar el corte de luz.
- **Sin conexión:** los eventos se guardan en disco y se envían al volver la conexión. Si la Pi se reinicia, vuelve **armada**.
- **Simulación:** el modo `--simular` (MockFactory) permite probar sin hardware desde la app.
- **Instalación:** `install.sh` (Raspberry Pi OS Lite 64 bits, venv, servicio systemd `alarma`, configuración en `/etc/alarma/config.env`). El `README.md` incluye el esquema de conexiones.

## Material elegido (≈ 300 €)
| Pieza | Elección |
|---|---|
| Raspberry Pi | Pi 4 de 4 GB (Kubii) |
| Alimentación de la Pi | Fuente oficial USB-C |
| Almacenamiento | microSD SanDisk Extreme de 32 GB A2 |
| SAI | Waveshare UPS HAT (B) con 2 baterías 18650 |
| Alimentación de sensores y sirena | Fuente de alarma de 13,8 V con batería de 12 V y 7 Ah |
| Puerta | Contacto magnético NC para puerta metálica |
| Movimiento | PIR Pyronix KX10DP |
| Sirena | Interior de 110 dB y 12 V |
| Sirena (control) | Relé optoacoplado de 5 V |
| Cámara | Tapo C210 |
| Instalación | Cable de alarma 4×0,22 + 2×0,5, caja estanca y bornas Wago |

## Próximos pasos
1. Subir el código al repositorio y dejar el CI en verde: `npm test`, `tsc`, `next build` y las pruebas de Python.
2. Crear el proyecto en Vercel, poner las variables y dar de alta la URL de redirección en Supabase Auth.
3. Probar de principio a fin con la Pi en simulación, desde un ordenador:
   - crear la clave en Ajustes;
   - ejecutar `python3 alarma.py --config config.env --simular`;
   - armar, abrir la puerta con el simulador, comprobar que salta la alarma y que llega el aviso, parar la sirena y desarmar.
4. Cuando llegue el material: montaje según `pi/README.md`, configuración de la cámara RTSP y prueba real en el trastero.
5. Mejoras opcionales:
   - etiqueta NFC en la puerta que abre «Desarmar»;
   - armado por horario;
   - módem 4G de respaldo;
   - avisar al otro miembro cuando alguien arma o desarma.

Recuerda: la cámara debe enfocar solo el interior del trastero, nunca zonas comunes.
