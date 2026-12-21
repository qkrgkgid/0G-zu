#!/usr/bin/env bash
# Publish the installed lab through Tailscale Funnel without opening router ports.
# Usage: bash deploy/lab/public.sh [on|off|status]
set -euo pipefail
umask 077
base="$HOME/.local/share/daycenter-lab"
app="$base/app"
env_file="$base/public.env"
unit=daycenter-lab.service
mode=${1:-on}
fail() { echo "중단 · $*" >&2; exit 1; }
[[ $EUID != 0 ]] || fail '일반 사용자로 실행하세요. sudo bash는 사용하지 마세요.'
[[ -f "$base/.registered" && -x "$app/node" ]] || fail '먼저 deploy/lab/install.sh로 시험 서버를 설치하세요.'
[[ $mode =~ ^(on|off|status)$ ]] || fail '사용법 · bash deploy/lab/public.sh [on|off|status]'

local_code() {
  curl -s --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:18300/admin/state || true
}
restart() {
  systemctl --user restart "$unit"
  for _ in {1..15}; do
    [[ $(local_code) == 401 ]] && return 0
    sleep 1
  done
  fail "서비스가 시작되지 않았습니다. journalctl --user -u $unit -n 20 으로 확인하세요."
}
current() { [[ -f "$env_file" ]] && sed -n 's/^LAB_ORIGIN=//p' "$env_file"; }

if [[ $mode == status ]]; then
  echo "외부 주소 · $(current || true)"
  [[ -f "$env_file" ]] || echo '외부 주소 미설정 · 내부 SSH 터널 전용'
  if command -v tailscale >/dev/null; then sudo tailscale funnel status || true; fi
  systemctl --user is-active "$unit" || true
  exit 0
fi

if [[ $mode == off ]]; then
  if command -v tailscale >/dev/null; then sudo tailscale funnel reset; fi
  rm -f -- "$env_file"
  restart
  echo '외부 공개 해제 · 다시 SSH 터널의 http://127.0.0.1:18300 으로 접속하세요.'
  exit 0
fi

[[ -t 0 && -t 1 ]] || fail '개인 SSH 창에서 직접 실행하세요.'
. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 ]] || fail 'Ubuntu 24.04 전용입니다.'
cat <<'TEXT'
일터 시험 서버를 인터넷에 공개합니다.
- Tailscale Funnel이 https://이름.ts.net 주소로 받은 요청을 이 VM의 127.0.0.1:18300에 전달합니다.
- 공유기·포티넷 포트는 열지 않습니다. VM에서 Tailscale로 나가는 연결만 사용합니다.
- 관리자 로그인 화면이 인터넷에 열립니다. 비밀번호와 OTP를 공유하지 말고 가상 자료만 사용하세요.
- 공개한 뒤에는 관리자도 새 https 주소로 접속합니다. 기존 SSH 터널 주소에서는 로그인할 수 없습니다.
- Tailscale 계정은 회사가 관리하는 계정을 쓰고 요금제와 업무 이용 조건을 확인하세요.
TEXT
read -rp '진행하려면 PUBLIC 입력 > ' answer
[[ $answer == PUBLIC ]] || exit 0

if ! command -v tailscale >/dev/null; then
  echo '1/4 · Tailscale 설치 (공식 패키지 저장소)'
  curl --proto '=https' -fsSL "https://pkgs.tailscale.com/stable/ubuntu/$VERSION_CODENAME.noarmor.gpg" |
    sudo tee /usr/share/keyrings/tailscale-archive-keyring.gpg >/dev/null
  sudo chmod 0644 /usr/share/keyrings/tailscale-archive-keyring.gpg
  curl --proto '=https' -fsSL "https://pkgs.tailscale.com/stable/ubuntu/$VERSION_CODENAME.tailscale-keyring.list" |
    sudo tee /etc/apt/sources.list.d/tailscale.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y tailscale tailscale-archive-keyring
else
  echo '1/4 · Tailscale 설치 확인'
fi

state() { sudo tailscale status --json 2>/dev/null | "$app/node" -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    try { const j = JSON.parse(s); console.log(j.BackendState + " " + (j.Self?.DNSName || "")); }
    catch { console.log("Unknown "); }
  });'; }
echo '2/4 · Tailscale 로그인'
read -r backend name <<<"$(state)"
if [[ $backend != Running ]]; then
  echo '아래 주소를 Windows 브라우저에서 열어 회사 Tailscale 계정으로 승인하세요.'
  sudo tailscale up
  read -r backend name <<<"$(state)"
fi
[[ $backend == Running && $name =~ ^[a-z0-9-]+\.[a-z0-9.-]+\.ts\.net\.?$ ]] || fail 'Tailscale 로그인 상태와 MagicDNS 이름을 확인하세요.'
origin="https://${name%.}"

echo "3/4 · 일터 서버 주소를 $origin 로 변경"
printf 'LAB_ORIGIN=%s\n' "$origin" > "$env_file.new"
mv -f -- "$env_file.new" "$env_file"
restart

echo '4/4 · Funnel 공개 · 처음이면 표시되는 링크에서 HTTPS와 Funnel 사용을 승인하세요.'
sudo tailscale funnel --bg 18300 || fail 'Funnel을 켜지 못했습니다. Tailscale 관리 화면에서 HTTPS와 Funnel 허용을 확인한 뒤 다시 실행하세요.'
for _ in {1..30}; do
  code=$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "$origin/admin/state" || true)
  if [[ $code == 401 ]]; then
    echo "공개 완료 · $origin"
    echo '휴대폰 Wi-Fi를 끄고 위 주소에서 관리자 로그인 화면이 경고 없이 열리는지 확인하세요.'
    echo '처음 공개한 직후에는 외부 DNS 반영에 몇 분 걸릴 수 있습니다.'
    echo '해제 · bash deploy/lab/public.sh off   상태 · bash deploy/lab/public.sh status'
    exit 0
  fi
  sleep 2
done
fail "HTTPS 응답을 확인하지 못했습니다. sudo tailscale funnel status 로 확인하세요. 해제하려면 bash deploy/lab/public.sh off"
