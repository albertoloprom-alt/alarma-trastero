#!/usr/bin/env bash
# Instala la alarma en la Raspberry Pi (Raspberry Pi OS Lite 64 bits). Ejecutar con: sudo bash install.sh
set -euo pipefail
cd "$(dirname "$0")"

apt-get update
apt-get install -y python3-venv python3-lgpio ffmpeg i2c-tools
raspi-config nonint do_i2c 0 || true

mkdir -p /opt/alarma /etc/alarma /var/lib/alarma
cp alarma.py /opt/alarma/
python3 -m venv --system-site-packages /opt/alarma/venv
/opt/alarma/venv/bin/pip install -r requirements.txt

if [ ! -f /etc/alarma/config.env ]; then
  cp config.env.example /etc/alarma/config.env
  chmod 600 /etc/alarma/config.env
  echo ">> Edita /etc/alarma/config.env (sudo nano /etc/alarma/config.env) y vuelve a ejecutar este script."
  exit 0
fi

cp alarma.service /etc/systemd/system/alarma.service
systemctl daemon-reload
systemctl enable --now alarma
sleep 3
systemctl --no-pager status alarma | head -15
echo ">> Listo. Registro en directo: journalctl -u alarma -f"
