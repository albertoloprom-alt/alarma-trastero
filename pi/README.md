# Alarma del trastero · Raspberry Pi

Programa de la Pi: lee los sensores, gestiona los estados, suena la sirena, hace fotos y vídeo, y se
sincroniza con la app cada 3 segundos. Sin internet sigue vigilando y sonando y sube lo pendiente al volver.

## 1. Probar sin hardware (en cualquier ordenador con Python 3.10+)
```bash
pip install gpiozero requests
cp config.env.example config.env     # rellena SUPABASE_URL, SUPABASE_KEY, APP_URL y DEVICE_KEY (app → Ajustes)
python3 alarma.py --config config.env --simular
```
En la app aparecerá «Conectado · modo simulación» y, en Ajustes, un simulador para abrir la puerta,
provocar movimiento, sabotaje o un corte de luz.

Pruebas de la lógica: `python3 -m unittest test_alarma.py`

## 2. Conexiones

Numeración BCM. Todos los sensores en **lazo normalmente cerrado (NC) entre el pin y GND**: si se abre la
puerta, se dispara el detector o alguien corta el cable, el lazo se abre y la Pi lo detecta.

```
 Raspberry Pi (GPIO)                         Fuente de alarma 12 V (con batería 7 Ah)
 ───────────────────                         ────────────────────────────────────────
 GPIO17 (pin 11) ──── contacto puerta ──┐     +12V ──┬── PIR  +12V
 GPIO27 (pin 13) ──── relé NC del PIR ──┤            └── relé COM ── NO ── sirena +
 GPIO22 (pin 15) ──── tamper PIR ── tamper sirena ──┤
 GND    (pin 9)  ───────────────────────┘     0V ───┬── PIR  GND
                                                    └── sirena −
 5V     (pin 2)  ──── relé VCC
 GND    (pin 6)  ──── relé GND
 GPIO23 (pin 16) ──── relé IN
```

- **Puerta:** contacto magnético NC. El imán en la hoja de la puerta, el contacto en el marco.
- **PIR:** se alimenta a 12 V. Su salida de **alarma (relé NC)** va entre GPIO27 y GND. Su **tamper** va en
  serie con el tamper de la sirena, entre GPIO22 y GND.
- **Sirena:** el relé de la Pi corta el +12 V de la sirena (COM ↔ NO). El negativo, directo a 0 V.
- **Importante:** **no unas el 0 V de la fuente de 12 V con GND de la Pi**, salvo que lo pida el fabricante
  del relé. Los sensores trabajan con contactos libres de tensión, así que la Pi nunca recibe 12 V.
- **SAI (Waveshare UPS HAT B):** se monta encima de la Pi y lleva 2 baterías 18650. La alarma lee la
  batería por I2C y avisa si se va la luz.

## 3. Instalación en la Pi
1. Graba **Raspberry Pi OS Lite (64 bits)** con *Raspberry Pi Imager*. En los ajustes del Imager pon la
   wifi del trastero, un usuario y activa SSH.
2. Copia esta carpeta a la Pi (por ejemplo `scp -r pi/ usuario@IP:~/alarma`) y entra por SSH.
3. `cd ~/alarma && sudo bash install.sh`. La primera vez crea `/etc/alarma/config.env`: rellénala con los
   datos de la app (Ajustes → Equipo del trastero) y la URL RTSP de la cámara.
4. `sudo bash install.sh` otra vez: deja la alarma como servicio, que arranca sola al encender.
5. Registro: `journalctl -u alarma -f`.

## 4. Cámara Tapo
En la app Tapo: Cámara → Configuración → Configuración avanzada → **Cuenta de la cámara**. Crea un
usuario y una contraseña y, en `config.env`, pon:
`CAMERA_RTSP=rtsp://usuario:contraseña@IP_CAMARA:554/stream1`

Conviene fijar la IP de la cámara en el router. Orienta la cámara solo al interior del trastero.
