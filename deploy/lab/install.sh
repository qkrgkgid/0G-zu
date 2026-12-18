#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
src=$PWD/deploy/lab
base="$HOME/.local/share/daycenter-lab"
units="$HOME/.config/systemd/user"
fail() { echo "중단 · $*" >&2; exit 1; }
[[ $EUID != 0 && -t 0 && -t 1 ]] || fail '일반 사용자로 개인 SSH 창에서 실행하세요. sudo bash는 사용하지 마세요.'
. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 && $(uname -m) == x86_64 ]] || fail 'Ubuntu 24.04 amd64 전용입니다.'
systemctl --user show-environment >/dev/null || fail 'SSH로 직접 로그인해 사용자 systemd 상태를 확인하세요.'
[[ $(df -Pk "$HOME" | awk 'END{print $4}') -ge 3145728 ]] || fail '여유 공간이 3 GiB 이상 필요합니다.'
if systemctl --user is-active --quiet daycenter-lab.service; then
  if [[ $(loginctl show-user "$(id -un)" -p Linger --value) != yes ]]; then
    read -rp '로그아웃 후 자동 실행을 설정하려면 LINGER 입력 > ' choice
    if [[ $choice == LINGER ]]; then sudo loginctl enable-linger "$(id -un)"; fi
  fi
  echo '기존 일터 시험 서버가 실행 중입니다. 재설치하지 않습니다.'
  exit 0
fi
[[ -z $(ss -H -ltn 'sport = :18300') ]] || fail '18300 포트를 사용 중입니다.'
[[ ! -e "$base" || -f "$base/.lab-v1" ]] || fail '기존 디렉터리를 확인하세요.'
echo '내부 시험 전용 · 사용자 계정에 앱, 암호화 DB, 매일 03:15(한국 시간) 전체 백업을 설정합니다.'
echo '필수 Ubuntu 패키지를 설치하고 이 계정의 사용자 서비스가 로그아웃 후에도 실행되도록 설정합니다.'
read -rp '진행하려면 INSTALL 입력 > ' answer
[[ $answer == INSTALL ]] || exit 0
if [[ ! -d "$base" ]]; then
  mkdir -p "$base"
  touch "$base/.lab-v1"
fi
if [[ ! -d "$base/app" ]]; then
  sudo apt-get update
  sudo apt-get install --no-install-recommends -y ca-certificates curl gpg xz-utils fonts-noto-cjk fonts-liberation fontconfig \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libgbm1 \
    libgtk-3-0t64 libnspr4 libnss3 libpango-1.0-0 libvulkan1 libx11-6 libxcb1 libxcomposite1 libxdamage1 \
    libxext6 libxfixes3 libxkbcommon0 libxrandr2
  bash "$src/prepare.sh"
fi
cd "$base/app"
mkdir -p "$units" "$base/data" "$base/backups"
export DAY_DATA="$base/data"
if [[ ! -e "$base/key.env" ]]; then
  [[ ! -e "$DAY_DATA/day.db" && ! -e "$base/.registered" ]] || fail 'DB 키가 없습니다. 기존 키를 복구하세요.'
  ./node --input-type=module -e 'import {writeFileSync} from "node:fs";import {randomBytes} from "node:crypto";writeFileSync("../key.env","DAY_KEY="+randomBytes(32).toString("hex")+"\n",{flag:"wx",mode:0o600})'
fi
if [[ ! -f "$base/.registered" ]]; then
  echo '총괄 아이디 labadmin · 인증 앱을 준비하세요. 등록 키를 캡처하거나 전송하지 마세요.'
  IFS= read -rs -p '새 비밀번호 (16~256자) > ' first; echo
  IFS= read -rs -p '비밀번호 확인 > ' second; echo
  [[ $first == "$second" && ${#first} -ge 16 && ${#first} -le 256 ]] || fail '비밀번호 길이와 일치 여부를 확인하세요.'
  ./node --env-file=../key.env register.js 3<<<"$first"
  unset first second
  touch "$base/.registered"
fi
[[ -s "$DAY_DATA/day.db" ]] || fail '등록된 DB가 없습니다. 백업을 확인하세요.'
for file in "$src"/daycenter-lab*.{service,timer}; do
  [[ -f "$file" ]] || continue
  target="$units/${file##*/}"
  if [[ -e "$target" ]]; then
    cmp -s "$file" "$target" || fail '사용자 서비스 설정이 달라 덮어쓰지 않습니다.'
  else
    install -m 600 "$file" "$target"
  fi
done
systemctl --user daemon-reload
systemctl --user start daycenter-lab-backup.service
systemctl --user enable --now daycenter-lab.service daycenter-lab-backup.timer
for i in {1..15}; do
  if [[ $(curl -s --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:18300/admin/state) == 401 ]]; then
    sudo loginctl enable-linger "$(id -un)"
    echo '설치 완료 · 로그인 차단 확인 및 첫 백업 성공. Windows SSH 터널을 통해 접속하세요.'
    exit 0
  fi
  sleep 1
done
fail '서비스 상태를 systemctl --user status daycenter-lab 로 확인하세요.'
