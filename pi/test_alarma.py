"""Pruebas de la lógica de la alarma con hardware falso (sin Raspberry Pi): python3 -m unittest test_alarma.py"""
import time
import unittest
from pathlib import Path

import alarma


class FakeHW:
    simulate = True

    def __init__(self):
        self.door = self.motion = self.tamper = False
        self.siren_on = False
        self.on_batt = False

    def door_open(self):
        return self.door

    def motion_now(self):
        return self.motion

    def tamper_open(self):
        return self.tamper

    def set_siren(self, on):
        self.siren_on = on

    def power(self):
        return self.on_batt, 90

    def sim_toggle(self, what):
        return "ok"


class FakeOut:
    def __init__(self):
        self.events = []

    def add(self, kind, detail=None, by=None, media=None):
        self.events.append(kind)


class FakeCam:
    ok = False

    def burst(self, n=3, gap=1.5):
        return []

    def clip(self, seconds=20):
        return None


def make(exit_delay=0, entry_delay=0, siren=60):
    hw, out = FakeHW(), FakeOut()
    a = alarma.Alarm(hw=hw, cam=FakeCam(), out=out, settings=alarma.Settings(exit_delay, entry_delay, siren, True))
    a.step()
    return a, hw, out


def settle():
    time.sleep(0.05)  # deja terminar los hilos de fotos


class AlarmTests(unittest.TestCase):
    def test_armar_y_desarmar(self):
        a, hw, out = make()
        self.assertEqual(a.command({"action": "arm", "by": "Alberto"}), "ok")
        self.assertEqual(a.mode, "armed")
        self.assertEqual(a.command({"action": "disarm", "by": "Alberto"}), "ok")
        self.assertEqual(a.mode, "disarmed")
        self.assertIn("armed", out.events)
        self.assertIn("disarmed", out.events)

    def test_no_arma_con_puerta_abierta(self):
        a, hw, _ = make()
        hw.door = True
        a.step()
        self.assertEqual(a.command({"action": "arm"}), "puerta abierta")
        self.assertEqual(a.mode, "disarmed")

    def test_tiempo_de_salida(self):
        a, hw, _ = make(exit_delay=1)
        a.command({"action": "arm"})
        self.assertEqual(a.mode, "arming")
        a.deadline = time.time() - 0.1
        a.step()
        self.assertEqual(a.mode, "armed")

    def test_entrada_y_alarma_si_no_desarma(self):
        a, hw, out = make(entry_delay=10)
        a.command({"action": "arm"})
        hw.door = True
        a.step()
        self.assertEqual(a.mode, "entry")
        self.assertFalse(hw.siren_on)
        a.deadline = time.time() - 0.1
        a.step()
        settle()
        self.assertEqual(a.mode, "alarm")
        self.assertTrue(hw.siren_on)
        self.assertIn("alarm", out.events)

    def test_desarmar_a_tiempo_no_suena(self):
        a, hw, _ = make(entry_delay=10)
        a.command({"action": "arm"})
        hw.door = True
        a.step()
        a.command({"action": "disarm"})
        a.deadline = time.time() - 0.1
        a.step()
        self.assertEqual(a.mode, "disarmed")
        self.assertFalse(hw.siren_on)

    def test_movimiento_armada_salta_al_momento(self):
        a, hw, _ = make(entry_delay=30)
        a.command({"action": "arm"})
        hw.motion = True
        a.step()
        settle()
        self.assertEqual(a.mode, "alarm")
        self.assertTrue(hw.siren_on)

    def test_sabotaje_desarmada_solo_avisa(self):
        a, hw, out = make()
        hw.tamper = True
        a.step()
        self.assertEqual(a.mode, "disarmed")
        self.assertFalse(hw.siren_on)
        self.assertIn("tamper", out.events)

    def test_sirena_se_para_sola_y_con_orden(self):
        a, hw, _ = make(siren=60)
        a.command({"action": "arm"})
        hw.motion = True
        a.step()
        settle()
        self.assertTrue(hw.siren_on)
        a.command({"action": "siren_off"})
        self.assertFalse(hw.siren_on)
        self.assertEqual(a.mode, "alarm")  # sigue en alarma hasta desarmar
        a.siren(60)
        a.siren_until = time.time() - 0.1
        a.step()
        self.assertFalse(hw.siren_on)

    def test_corte_de_luz(self):
        a, hw, out = make()
        hw.on_batt = True
        a.step()
        self.assertIn("power_lost", out.events)
        hw.on_batt = False
        a.step()
        self.assertIn("power_restored", out.events)

    def test_estado_para_la_app(self):
        a, hw, _ = make()
        hw.door = True
        a.step()
        s = a.snapshot_state()
        self.assertEqual(s["sensors"]["door"], "open")
        self.assertEqual(s["mode"], "disarmed")


if __name__ == "__main__":
    unittest.main()


class FakeResp:
    def __init__(self, status, body=None):
        self.status_code = status
        self.ok = 200 <= status < 300
        self._body = body or {}
        self.text = ""

    def json(self):
        return self._body


class OutboxSendTests(unittest.TestCase):
    """Envío de eventos: los vídeos grandes van por URL firmada (Vercel no admite más de 4,5 MB)."""

    def setUp(self):
        import tempfile
        from unittest import mock

        self.tmp = Path(tempfile.mkdtemp())
        self.box = alarma.Outbox.__new__(alarma.Outbox)  # sin el hilo de envío
        self.box.cfg = alarma.Config("https://x.supabase.co", "pk", "https://app", "clave", data_dir=self.tmp)
        self.calls = []
        self.responses = {}
        self.mock = mock

    def fake(self, method):
        def f(url, **kw):
            self.calls.append((method, url, kw))
            return self.responses.get((method, url.split("?")[0]), FakeResp(200))
        return f

    def send(self, item):
        with self.mock.patch.object(alarma.requests, "post", self.fake("POST")), \
             self.mock.patch.object(alarma.requests, "put", self.fake("PUT")):
            return self.box._send(item)

    def test_foto_pequena_va_en_el_evento(self):
        foto = self.tmp / "1.jpg"
        foto.write_bytes(b"x" * 1000)
        self.assertTrue(self.send({"kind": "alarm", "at": "2026-10-09T10:00:00+00:00", "media": [str(foto)]}))
        self.assertEqual([c[1] for c in self.calls], ["https://app/api/device/event"])
        self.assertIsNotNone(self.calls[0][2]["files"])

    def test_video_grande_va_por_url_firmada(self):
        video = self.tmp / "1.mp4"
        video.write_bytes(b"x" * (alarma.Outbox.DIRECT_MAX + 1))
        self.responses[("POST", "https://app/api/device/upload")] = FakeResp(200, {"path": "2026-10-09/v.mp4", "url": "https://s/up"})
        self.assertTrue(self.send({"kind": "snapshot", "at": "2026-10-09T10:00:00+00:00", "media": [str(video)]}))
        self.assertEqual([c[0] + " " + c[1] for c in self.calls],
                         ["POST https://app/api/device/upload", "PUT https://s/up", "POST https://app/api/device/event"])
        self.assertEqual(self.calls[2][2]["data"]["media_path"], ["2026-10-09/v.mp4"])
        self.assertIsNone(self.calls[2][2]["files"])

    def test_no_repite_la_subida_si_falla_el_evento(self):
        video = self.tmp / "2.mp4"
        video.write_bytes(b"x" * (alarma.Outbox.DIRECT_MAX + 1))
        self.responses[("POST", "https://app/api/device/upload")] = FakeResp(200, {"path": "2026-10-09/v.mp4", "url": "https://s/up"})
        self.responses[("POST", "https://app/api/device/event")] = FakeResp(503)
        item = {"kind": "snapshot", "at": "2026-10-09T10:00:00+00:00", "media": [str(video)]}
        self.assertFalse(self.send(item))
        self.responses[("POST", "https://app/api/device/event")] = FakeResp(200)
        self.calls.clear()
        self.assertTrue(self.send(item))
        self.assertEqual([c[1] for c in self.calls], ["https://app/api/device/event"])
        self.assertEqual(self.calls[0][2]["data"]["media_path"], ["2026-10-09/v.mp4"])

    def test_reintenta_sin_clave_y_descarta_lo_invalido(self):
        self.responses[("POST", "https://app/api/device/event")] = FakeResp(401)
        self.assertFalse(self.send({"kind": "motion"}))
        self.responses[("POST", "https://app/api/device/event")] = FakeResp(413)
        self.assertTrue(self.send({"kind": "motion"}))
