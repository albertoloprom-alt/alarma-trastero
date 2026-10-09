#!/usr/bin/env python3
"""Alarma del trastero: programa de la Raspberry Pi.

Lee los sensores cableados (puerta, movimiento y sabotaje, en lazos normalmente cerrados), gestiona los
estados de la alarma, hace sonar la sirena, saca fotos y vídeo de la cámara (RTSP con ffmpeg) y se
sincroniza con la app cada pocos segundos. Si se cae internet sigue vigilando y sonando, y sube lo
pendiente cuando vuelve la conexión.

Uso:  python3 alarma.py --config /etc/alarma/config.env          (equipo real)
      python3 alarma.py --config config.env --simular            (sin hardware: sensores simulados desde la app)
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import queue
import shutil
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import requests

VERSION = "1.0.0"
log = logging.getLogger("alarma")


# ---------------------------------------------------------------- configuración
def load_env(path: str | None) -> dict[str, str]:
    cfg = dict(os.environ)
    if path and Path(path).exists():
        for line in Path(path).read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            cfg[k.strip()] = v.strip().strip('"').strip("'")
    return cfg


@dataclass
class Config:
    supabase_url: str
    supabase_key: str
    app_url: str
    device_key: str
    camera_rtsp: str = ""
    pin_door: int = 17
    pin_motion: int = 27
    pin_tamper: int = 22
    pin_siren: int = 23
    siren_active_low: bool = True
    ups: str = "none"  # none | waveshare_b
    data_dir: Path = Path("/var/lib/alarma")
    sync_seconds: float = 3.0

    @staticmethod
    def from_env(e: dict[str, str]) -> "Config":
        need = ["SUPABASE_URL", "SUPABASE_KEY", "APP_URL", "DEVICE_KEY"]
        missing = [k for k in need if not e.get(k)]
        if missing:
            raise SystemExit(f"Faltan en la configuración: {', '.join(missing)}")
        return Config(
            supabase_url=e["SUPABASE_URL"].rstrip("/"),
            supabase_key=e["SUPABASE_KEY"],
            app_url=e["APP_URL"].rstrip("/"),
            device_key=e["DEVICE_KEY"],
            camera_rtsp=e.get("CAMERA_RTSP", ""),
            pin_door=int(e.get("PIN_DOOR", 17)),
            pin_motion=int(e.get("PIN_MOTION", 27)),
            pin_tamper=int(e.get("PIN_TAMPER", 22)),
            pin_siren=int(e.get("PIN_SIREN", 23)),
            siren_active_low=e.get("SIREN_ACTIVE_LOW", "1") == "1",
            ups=e.get("UPS", "none"),
            data_dir=Path(e.get("DATA_DIR", "/var/lib/alarma")),
            sync_seconds=float(e.get("SYNC_SECONDS", 3)),
        )


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------- hardware
class Hardware:
    """Sensores en lazo cerrado a GND con pull-up interno: cerrado = LOW (todo bien), abierto = HIGH (alerta).
    Un cable cortado se ve como abierto, así que también dispara."""

    def __init__(self, cfg: Config, simulate: bool):
        self.simulate = simulate
        if simulate:
            from gpiozero import Device
            from gpiozero.pins.mock import MockFactory

            Device.pin_factory = MockFactory()
        from gpiozero import Button, OutputDevice

        self.door = Button(cfg.pin_door, pull_up=True, bounce_time=0.05)
        self.motion = Button(cfg.pin_motion, pull_up=True, bounce_time=0.05)
        self.tamper = Button(cfg.pin_tamper, pull_up=True, bounce_time=0.05)
        self.siren = OutputDevice(cfg.pin_siren, active_high=not cfg.siren_active_low, initial_value=False)
        self.sim_on_battery = False
        if simulate:  # en reposo: todos los lazos cerrados
            for b in (self.door, self.motion, self.tamper):
                b.pin.drive_low()
        self.ups = UPS(cfg.ups) if not simulate else None

    # True = lazo abierto (alerta)
    def door_open(self) -> bool:
        return not self.door.is_pressed

    def motion_now(self) -> bool:
        return not self.motion.is_pressed

    def tamper_open(self) -> bool:
        return not self.tamper.is_pressed

    def set_siren(self, on: bool):
        self.siren.on() if on else self.siren.off()

    def power(self) -> tuple[bool | None, int | None]:
        if self.simulate:
            return self.sim_on_battery, 80 if self.sim_on_battery else 100
        return self.ups.read() if self.ups else (None, None)

    # ---- simulador (órdenes sim_* desde la app)
    def sim_toggle(self, what: str):
        if not self.simulate:
            return "no está en simulación"
        if what == "sim_power":
            self.sim_on_battery = not self.sim_on_battery
            return "batería" if self.sim_on_battery else "red"
        btn = {"sim_door": self.door, "sim_motion": self.motion, "sim_tamper": self.tamper}[what]
        if what == "sim_motion":  # pulso de 3 s
            btn.pin.drive_high()
            threading.Timer(3, btn.pin.drive_low).start()
            return "movimiento"
        if btn.is_pressed:
            btn.pin.drive_high()
            return "abierto"
        btn.pin.drive_low()
        return "cerrado"


class UPS:
    """SAI Waveshare UPS HAT (B): INA219 en I2C 0x42. Corriente negativa = descargando (sin luz)."""

    def __init__(self, kind: str):
        self.kind = kind
        self.bus = None
        if kind == "waveshare_b":
            try:
                import smbus2

                self.bus = smbus2.SMBus(1)
                # calibración y configuración (32 V, ±320 mV, 12 bits) como el ejemplo del fabricante
                self._write(0x05, 4096)
                self._write(0x00, 0x3EEF)
            except Exception as e:  # noqa: BLE001
                log.warning("SAI no disponible: %s", e)
                self.bus = None

    def _write(self, reg: int, value: int):
        self.bus.write_i2c_block_data(0x42, reg, [(value >> 8) & 0xFF, value & 0xFF])

    def _read(self, reg: int) -> int:
        d = self.bus.read_i2c_block_data(0x42, reg, 2)
        v = (d[0] << 8) | d[1]
        return v - 65536 if v > 32767 else v

    def read(self) -> tuple[bool | None, int | None]:
        if not self.bus:
            return None, None
        try:
            volts = (self._read(0x02) >> 3) * 0.004
            current_ma = self._read(0x04) * 0.1
            pct = int(max(0, min(100, (volts - 6.0) / 2.4 * 100)))  # 2 celdas: 6,0 V vacía, 8,4 V llena
            return current_ma < -50, pct
        except Exception:  # noqa: BLE001
            return None, None


class Camera:
    def __init__(self, rtsp: str, out_dir: Path):
        self.rtsp = rtsp
        self.out = out_dir
        self.out.mkdir(parents=True, exist_ok=True)
        self.ok = bool(rtsp) and shutil.which("ffmpeg") is not None

    def snapshot(self) -> Path | None:
        if not self.ok:
            return None
        path = self.out / f"{int(time.time() * 1000)}.jpg"
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-rtsp_transport", "tcp", "-i", self.rtsp, "-frames:v", "1", "-q:v", "3", str(path)]
        try:
            subprocess.run(cmd, timeout=15, check=True)
            return path if path.exists() else None
        except Exception as e:  # noqa: BLE001
            log.warning("foto fallida: %s", e)
            return None

    def burst(self, n: int = 3, gap: float = 1.5) -> list[Path]:
        shots = []
        for i in range(n):
            p = self.snapshot()
            if p:
                shots.append(p)
            if i < n - 1:
                time.sleep(gap)
        return shots

    def clip(self, seconds: int = 20) -> Path | None:
        if not self.ok:
            return None
        path = self.out / f"{int(time.time() * 1000)}.mp4"
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-rtsp_transport", "tcp", "-i", self.rtsp, "-t", str(seconds),
               "-c:v", "copy", "-an", "-movflags", "+faststart", str(path)]
        try:
            subprocess.run(cmd, timeout=seconds + 20, check=True)
            return path if path.exists() else None
        except Exception as e:  # noqa: BLE001
            log.warning("vídeo fallido: %s", e)
            return None


# ---------------------------------------------------------------- cola de eventos (sobrevive a cortes)
class UploadError(Exception):
    pass


class Outbox:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.dir = cfg.data_dir / "pendientes"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.wake = threading.Event()
        threading.Thread(target=self._loop, daemon=True).start()

    def add(self, kind: str, detail: str | None = None, by: str | None = None, media: list[Path] | None = None):
        item = {"kind": kind, "detail": detail, "by": by, "at": now_iso(), "media": [str(m) for m in (media or [])]}
        (self.dir / f"{time.time_ns()}-{uuid.uuid4().hex[:6]}.json").write_text(json.dumps(item), encoding="utf-8")
        log.info("evento %s %s", kind, detail or "")
        self.wake.set()

    # Vercel rechaza peticiones de más de 4,5 MB: lo que pase de este tamaño (los vídeos) se sube
    # directamente a Supabase Storage con una URL firmada y en el evento solo va su ruta.
    DIRECT_MAX = 3 * 1024 * 1024

    def _upload_direct(self, p: Path, at: str) -> str | None:
        """Sube un fichero grande con una URL firmada. Devuelve su ruta en el almacenamiento, o None si falla."""
        headers = {"x-device-key": self.cfg.device_key}
        r = requests.post(f"{self.cfg.app_url}/api/device/upload", json={"name": p.name, "at": at}, headers=headers, timeout=20)
        if r.status_code != 200:
            raise UploadError(r.status_code)
        info = r.json()
        ctype = "video/mp4" if p.suffix == ".mp4" else "image/jpeg"
        with p.open("rb") as fh:
            up = requests.put(info["url"], data=fh, headers={"Content-Type": ctype, "x-upsert": "true", "apikey": self.cfg.supabase_key},
                              timeout=300)
        if not up.ok:
            raise UploadError(up.status_code)
        return info["path"]

    def _send(self, item: dict) -> bool:
        """True si el evento ya no hay que reintentarlo (enviado, o rechazado sin remedio)."""
        files = []
        try:
            data: dict = {k: v for k, v in item.items() if k not in ("media", "media_paths") and v is not None}
            # rutas de ficheros grandes ya subidos en un intento anterior (para no repetir la subida)
            paths: list[str] = list(item.get("media_paths", []))
            for m in item.get("media", []):
                p = Path(m)
                if not p.exists() or str(p) in item.get("uploaded", []):
                    continue
                if p.stat().st_size > self.DIRECT_MAX:
                    paths.append(self._upload_direct(p, item.get("at") or now_iso()))
                    item.setdefault("uploaded", []).append(str(p))
                    item["media_paths"] = paths
                else:
                    files.append(("media", (p.name, p.open("rb"), "video/mp4" if p.suffix == ".mp4" else "image/jpeg")))
            if paths:
                data["media_path"] = paths
            data.pop("uploaded", None)
            r = requests.post(f"{self.cfg.app_url}/api/device/event", data=data, files=files or None,
                              headers={"x-device-key": self.cfg.device_key}, timeout=60)
            if 200 <= r.status_code < 300:
                return True
            if r.status_code in (401, 408, 429) or r.status_code >= 500:
                log.warning("evento %s: %s, se reintentará", item.get("kind"), r.status_code)
                return False
            log.error("evento %s rechazado (%s): %s", item.get("kind"), r.status_code, r.text[:200])
            return True  # no tiene arreglo: no bloquea la cola
        except UploadError as e:
            log.warning("subida de %s fallida (%s), se reintentará", item.get("kind"), e)
            return False
        except requests.RequestException:
            return False
        finally:
            for _, (_, fh, _) in files:
                fh.close()

    def _loop(self):
        while True:
            for f in sorted(self.dir.glob("*.json")):
                item = json.loads(f.read_text(encoding="utf-8"))
                if self._send(item):
                    f.unlink(missing_ok=True)
                    for m in item.get("media", []):
                        Path(m).unlink(missing_ok=True)
                else:
                    # se guarda lo ya subido (vídeos) para no repetirlo en el siguiente intento
                    f.write_text(json.dumps(item), encoding="utf-8")
                    break  # sin conexión: se reintenta luego, en orden
            self.wake.wait(10)
            self.wake.clear()


# ---------------------------------------------------------------- lógica de la alarma
@dataclass
class Settings:
    exit_delay: int = 30
    entry_delay: int = 20
    siren_seconds: int = 180
    siren_enabled: bool = True


@dataclass
class Alarm:
    hw: Hardware
    cam: Camera
    out: Outbox
    settings: Settings = field(default_factory=Settings)
    mode: str = "disarmed"
    changed_by: str | None = None
    deadline: float = 0.0
    siren_until: float = 0.0
    alarm_cycles: int = 0
    last: dict = field(default_factory=dict)
    acks: list = field(default_factory=list)
    lock: threading.Lock = field(default_factory=threading.Lock)

    def set_mode(self, mode: str, by: str | None = None, detail: str | None = None, media: list[Path] | None = None):
        self.mode = mode
        if by:
            self.changed_by = by
        if mode in ("armed", "disarmed", "arming"):
            self.out.add(mode, detail, by, media)

    def siren(self, seconds: float):
        if not self.settings.siren_enabled and seconds > 3:
            return
        self.siren_until = time.time() + seconds
        self.hw.set_siren(True)

    def stop_siren(self):
        self.siren_until = 0
        self.hw.set_siren(False)

    def media_async(self, kind: str, detail: str | None, clip: bool = False):
        def work():
            shots = self.cam.burst(3 if kind in ("alarm", "entry") else 1)
            self.out.add(kind, detail, None, shots)
            if clip:
                v = self.cam.clip(20)
                if v:
                    self.out.add("snapshot", "Vídeo de la alarma", None, [v])
        threading.Thread(target=work, daemon=True).start()

    def trigger(self, why: str):
        if self.alarm_cycles >= 3 and self.mode == "alarm":
            return  # no más de 3 ciclos de sirena seguidos
        self.mode = "alarm"
        self.alarm_cycles += 1
        self.siren(self.settings.siren_seconds)
        self.media_async("alarm", why, clip=True)

    # órdenes de la app
    def command(self, c: dict) -> str:
        a, by = c["action"], c.get("by")
        with self.lock:
            if a == "arm":
                if self.mode != "disarmed":
                    return "ya estaba armada"
                if self.hw.door_open():
                    self.out.add("arming", "No se pudo armar: la puerta está abierta", by)
                    return "puerta abierta"
                self.deadline = time.time() + self.settings.exit_delay
                self.alarm_cycles = 0
                self.set_mode("arming", by, f"Se arma en {self.settings.exit_delay} s")
                if self.settings.exit_delay == 0:
                    self.set_mode("armed", by)
                return "ok"
            if a == "disarm":
                self.stop_siren()
                self.alarm_cycles = 0
                self.set_mode("disarmed", by)
                return "ok"
            if a == "siren_off":
                self.stop_siren()
                self.out.add("siren_off", None, by)
                return "ok"
            if a == "siren_test":
                self.siren_until = time.time() + 2
                self.hw.set_siren(True)
                self.out.add("siren_test", None, by)
                return "ok"
            if a == "snapshot":
                self.media_async("snapshot", f"Pedida por {by}" if by else None)
                return "ok" if self.cam.ok else "sin cámara configurada"
            if a.startswith("sim_"):
                return self.hw.sim_toggle(a)
            return "orden desconocida"

    def step(self):
        """Se llama 5 veces por segundo."""
        now = time.time()
        door, motion, tamper = self.hw.door_open(), self.hw.motion_now(), self.hw.tamper_open()
        on_batt, pct = self.hw.power()
        with self.lock:
            prev = self.last
            # cambios de sensores (siempre al historial)
            if prev and door != prev.get("door"):
                self.out.add("door_open" if door else "door_closed")
            if prev and motion and not prev.get("motion") and self.mode != "disarmed":
                self.out.add("motion")
            if prev and tamper and not prev.get("tamper"):
                self.out.add("tamper", "Tapa de la sirena o del detector abierta, o cable cortado")
                if self.mode in ("armed", "entry", "arming"):
                    self.trigger("Sabotaje con la alarma armada")
            if prev and on_batt is not None and on_batt != prev.get("on_batt"):
                self.out.add("power_lost" if on_batt else "power_restored", f"Batería {pct} %" if pct is not None else None)
            if prev and pct is not None and pct < 20 <= (prev.get("pct") or 100) and on_batt:
                self.out.add("battery_low", f"Queda {pct} %")

            # estados
            if self.mode == "arming" and now >= self.deadline:
                self.set_mode("armed", None, "Armada")
            elif self.mode == "armed":
                if door and not prev.get("door"):
                    self.mode = "entry"
                    self.deadline = now + self.settings.entry_delay
                    self.media_async("entry", f"Tienes {self.settings.entry_delay} s para desarmar")
                    if self.settings.entry_delay == 0:
                        self.trigger("Puerta abierta")
                elif motion and not prev.get("motion"):
                    self.trigger("Movimiento dentro con la puerta cerrada")
            elif self.mode == "entry" and now >= self.deadline:
                self.trigger("Puerta abierta y no se desarmó a tiempo")
            elif self.mode == "alarm" and self.siren_until == 0 and ((door and not prev.get("door")) or (motion and not prev.get("motion"))):
                self.trigger("Nueva detección durante la alarma")

            if self.siren_until and now >= self.siren_until:
                self.stop_siren()

            self.last = {"door": door, "motion": motion, "tamper": tamper, "on_batt": on_batt, "pct": pct}

    def snapshot_state(self) -> dict:
        with self.lock:
            l = self.last
            acks, self.acks = self.acks, []
            return {
                "mode": self.mode,
                "changed_by": self.changed_by,
                "sensors": {"door": "open" if l.get("door") else "closed", "motion": bool(l.get("motion")), "tamper": bool(l.get("tamper"))},
                "siren_on": self.siren_until > 0,
                "on_battery": l.get("on_batt"),
                "battery_pct": l.get("pct"),
                "version": VERSION,
                "simulated": self.hw.simulate,
                "acks": acks,
            }


# ---------------------------------------------------------------- sincronización con la app
def sync_loop(cfg: Config, alarm: Alarm, state_file: Path):
    url = f"{cfg.supabase_url}/rest/v1/rpc/alarm_device_sync"
    headers = {"apikey": cfg.supabase_key, "Authorization": f"Bearer {cfg.supabase_key}", "Content-Type": "application/json"}
    fails = 0
    saved = None
    while True:
        payload = alarm.snapshot_state()
        try:
            r = requests.post(url, json={"p_key": cfg.device_key, "p_state": payload}, headers=headers, timeout=10)
            if r.status_code == 200:
                fails = 0
                data = r.json()
                s = data.get("settings") or {}
                alarm.settings = Settings(
                    exit_delay=int(s.get("exit_delay", 30)),
                    entry_delay=int(s.get("entry_delay", 20)),
                    siren_seconds=int(s.get("siren_seconds", 180)),
                    siren_enabled=bool(s.get("siren_enabled", True)),
                )
                for c in data.get("commands", []):
                    result = alarm.command(c)
                    log.info("orden %s de %s: %s", c["action"], c.get("by"), result)
                    alarm.acks.append({"id": c["id"], "result": result})
            else:
                fails += 1
                alarm.acks = payload["acks"] + alarm.acks  # se reintentan
                log.warning("sincronización %s: %s", r.status_code, r.text[:200])
        except requests.RequestException as e:
            fails += 1
            alarm.acks = payload["acks"] + alarm.acks
            if fails in (1, 10) or fails % 100 == 0:
                log.warning("sin conexión (%s): %s", fails, e)
        # se guarda el modo por si se reinicia la Pi (un corte de luz no debe desarmarla)
        # (solo si cambia, para no desgastar la tarjeta microSD escribiendo cada 3 s)
        current = json.dumps({"mode": alarm.mode, "changed_by": alarm.changed_by})
        if current != saved:
            state_file.write_text(current, encoding="utf-8")
            saved = current
        time.sleep(cfg.sync_seconds if fails == 0 else min(30, cfg.sync_seconds * (1 + fails)))


def main():
    ap = argparse.ArgumentParser(description="Alarma del trastero")
    ap.add_argument("--config", default="/etc/alarma/config.env")
    ap.add_argument("--simular", action="store_true", help="sin hardware: sensores simulados desde la app")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    env = load_env(args.config)
    simulate = args.simular or env.get("SIMULATE") == "1"
    if simulate and not env.get("DATA_DIR"):
        env["DATA_DIR"] = str(Path.home() / ".alarma")
    cfg = Config.from_env(env)
    cfg.data_dir.mkdir(parents=True, exist_ok=True)

    hw = Hardware(cfg, simulate)
    alarm = Alarm(hw=hw, cam=Camera(cfg.camera_rtsp, cfg.data_dir / "media"), out=Outbox(cfg))

    state_file = cfg.data_dir / "estado.json"
    if state_file.exists():
        try:
            saved = json.loads(state_file.read_text(encoding="utf-8"))
            if saved.get("mode") in ("armed", "entry", "alarm", "arming"):
                alarm.mode = "armed"  # tras un reinicio vuelve armada (sin sirena)
                alarm.changed_by = saved.get("changed_by")
        except Exception:  # noqa: BLE001
            pass
    alarm.out.add("started", f"Versión {VERSION}{' (simulación)' if simulate else ''} · modo {alarm.mode}")

    threading.Thread(target=sync_loop, args=(cfg, alarm, state_file), daemon=True).start()
    log.info("Alarma en marcha (%s). Ctrl+C para salir.", "simulación" if simulate else "hardware")
    try:
        while True:
            alarm.step()
            time.sleep(0.2)
    except KeyboardInterrupt:
        hw.set_siren(False)


if __name__ == "__main__":
    main()
