#!/usr/bin/env bash
# TurantPhoto test server: admin Console + API + Expo dev server, in Docker.
#   sudo ./setup.sh         start / update
#   sudo ./setup.sh otp     latest login OTP
#   sudo ./setup.sh info    links + admin login
#   sudo ./setup.sh logs    live logs
#   sudo ./setup.sh stop    stop everything (data is kept)
# Optional on the first run: DOMAIN=test.example.in PUBLIC_IP=1.2.3.4 ADMIN_EMAIL=you@example.in
set -euo pipefail
cd "$(dirname "$0")"
die() { echo "✕ $*" >&2; exit 1; }
load() { [ -f .env ] || die "Pehle sudo ./setup.sh chalao"; set -a; . ./.env; set +a; }
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

info() {
  load
  cat <<T

Admin Console : $API_URL/console
Login         : $ADMIN_EMAIL / $ADMIN_PASSWORD
Expo Go       : exp://$PUBLIC_IP:8081

T
  printf %s "exp://$PUBLIC_IP:8081" | timeout 40 docker compose exec -T expo npx -y qrcode-terminal 2>/dev/null || true
}

case "${1:-up}" in
  otp)  load; docker compose exec -T api sh -c "grep 'OTP STUB' storage/logs/laravel.log | tail -1" | sed -nE 's/.*"mobile":"([^"]*)","otp":"([0-9]+)".*/\1  OTP: \2/p' | grep . || die "Abhi koi OTP nahi. App me OTP mangao, phir chalao"; exit ;;
  info) info; exit ;;
  logs) load; exec docker compose logs -f --tail 50 ;;
  stop) load; docker compose down; exit ;;
  up) ;;
  *) die "Use: setup.sh [otp|info|logs|stop]" ;;
esac

[ "$(id -u)" = 0 ] || die "sudo ke saath chalao: sudo ./setup.sh"
command -v docker >/dev/null || { echo "→ Docker install ho raha hai"; curl -fsSL https://get.docker.com | sh; }
if ! docker info >/dev/null 2>&1; then
  echo "→ Docker start ho raha hai"
  systemctl enable --now docker 2>/dev/null || service docker start || true
  for _ in $(seq 15); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || die "Docker start nahi hua. Ye output bhejo: sudo systemctl status docker --no-pager; sudo journalctl -u docker -n 30 --no-pager"
fi
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 nahi hai. Ye chalao: curl -fsSL https://get.docker.com | sudo sh"

if [ ! -f .env ]; then
  PUBLIC_IP="${PUBLIC_IP:-$(curl -4 -fsS -m 10 https://api.ipify.org || true)}"
  [[ "$PUBLIC_IP" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || die "Public IP nahi mila. Aise chalao: sudo PUBLIC_IP=1.2.3.4 ./setup.sh"
  port_busy 8081 && die "Port 8081 par pehle se kuch chal raha hai"
  if port_busy 80 || port_busy 443; then
    # Another site already lives here: leave it alone and use plain HTTP on 8000.
    port_busy 8000 && die "Port 80/443 aur 8000 teeno busy hain"
    echo "→ Port 80/443 par koi site hai, use nahi chhedenge. Console http port 8000 par chalega"
    SERVER_NAME=":80"; API_URL="http://$PUBLIC_IP:8000"; A="8000:80"; B="127.0.0.1:8443:443"
  else
    SERVER_NAME="${DOMAIN:-${PUBLIC_IP//./-}.sslip.io}"; API_URL="https://$SERVER_NAME"; A="80:80"; B="443:443"
  fi
  umask 077
  cat > .env <<T
PUBLIC_IP=$PUBLIC_IP
SERVER_NAME=$SERVER_NAME
API_URL=$API_URL
API_PORTS_A=$A
API_PORTS_B=$B
APP_KEY=base64:$(openssl rand -base64 32)
ADMIN_EMAIL=${ADMIN_EMAIL:-admin@turantphoto.in}
ADMIN_PASSWORD=$(openssl rand -hex 10)
T
fi
load
docker compose up -d --build

wait_for() { # name url
  printf '→ %s ' "$1"
  for _ in $(seq 100); do curl -fsS -m 4 -o /dev/null "$2" 2>/dev/null && { echo "✓"; return; }; printf .; sleep 3; done
  echo; echo "⚠ $1 abhi ready nahi. Dekho: sudo ./setup.sh logs"
}
wait_for "Admin Console" "$API_URL/up"
wait_for "Expo server" "http://127.0.0.1:8081/status"
info
