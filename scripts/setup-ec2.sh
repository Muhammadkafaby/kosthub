#!/usr/bin/env bash
# KostHub — penyiapan server Amazon Linux 2023.
# Jalankan sebagai root: sudo bash scripts/setup-ec2.sh
# Skrip ini idempoten: aman dijalankan ulang untuk memperbarui aplikasi.

set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/Muhammadkafaby/kosthub.git}"
APP_DIR="${APP_DIR:-/opt/kosthub}"
SERVICE="${SERVICE:-kosthub}"
APP_USER="${APP_USER:-kosthub}"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Skrip ini harus dijalankan sebagai root: sudo bash $0" >&2
  exit 1
fi

echo "==> Memasang paket dasar"
dnf install -y git python3 python3-pip nginx

echo "==> Menyiapkan user sistem ${APP_USER}"
if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "/home/${APP_USER}" --shell /sbin/nologin "${APP_USER}"
fi

echo "==> Mengambil source aplikasi"
if [[ -d "${APP_DIR}/.git" ]]; then
  git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" pull --ff-only
elif [[ -e "${APP_DIR}" ]]; then
  echo "Direktori ${APP_DIR} sudah ada tetapi bukan repositori Git. Periksa manual." >&2
  exit 1
else
  mkdir -p "$(dirname "${APP_DIR}")"
  git clone "${REPO_URL}" "${APP_DIR}"
fi

echo "==> Menyiapkan virtualenv dan dependensi"
python3 -m venv "${APP_DIR}/.venv"
"${APP_DIR}/.venv/bin/pip" install --upgrade pip
"${APP_DIR}/.venv/bin/pip" install -r "${APP_DIR}/requirements.txt"

echo "==> Mengatur kepemilikan file"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"

echo "==> Menulis unit systemd /etc/systemd/system/${SERVICE}.service"
cat > "/etc/systemd/system/${SERVICE}.service" <<EOF
[Unit]
Description=KostHub — API dan frontend (gunicorn)
After=network.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=PYTHONUNBUFFERED=1
ExecStart=${APP_DIR}/.venv/bin/gunicorn --chdir backend --worker-class gthread --workers 1 --threads 8 -b 0.0.0.0:8000 app:app
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
chmod 644 "/etc/systemd/system/${SERVICE}.service"

echo "==> Mengaktifkan layanan aplikasi"
systemctl daemon-reload
systemctl enable --now "${SERVICE}"
systemctl --no-pager --full status "${SERVICE}"

echo "==> Menulis konfigurasi Nginx /etc/nginx/conf.d/kosthub.conf"
# Server default bawaan paket (bila ada) dinonaktifkan agar tidak bentrok
# dengan default_server KostHub pada port 80.
if [[ -f /etc/nginx/conf.d/default.conf ]] && grep -q 'default_server' /etc/nginx/conf.d/default.conf; then
  mv -f /etc/nginx/conf.d/default.conf /etc/nginx/conf.d/default.conf.disabled
fi

cat > /etc/nginx/conf.d/kosthub.conf <<'EOF'
server {
    listen 80 default_server;
    server_name _;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

echo "==> Memeriksa konfigurasi Nginx"
nginx -t

echo "==> Mengaktifkan Nginx"
systemctl enable --now nginx
systemctl reload nginx

wait_for_health() {
  local url="$1" label="$2"
  for i in $(seq 1 15); do
    if curl -fsS "${url}"; then
      echo
      return 0
    fi
    if [[ "${i}" -eq 15 ]]; then
      echo "Health check ${label} gagal: ${url} tidak merespons." >&2
      return 1
    fi
    sleep 2
  done
}

echo "==> Health check Gunicorn (port 8000)"
wait_for_health "http://127.0.0.1:8000/api/health" "gunicorn"

echo "==> Health check Nginx (port 80)"
wait_for_health "http://127.0.0.1/api/health" "nginx"
