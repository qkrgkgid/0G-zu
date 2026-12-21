#!/usr/bin/env bash
# Update the installed loopback lab only. Keep credentials, data and snapshots outside app.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
base="$HOME/.local/share/daycenter-lab"
app="$base/app"
unit=daycenter-lab.service
backup=daycenter-lab-backup.service
fail(){ echo "$1" >&2; exit 1; }
[[ -f "$base/.registered" && -s "$base/key.env" && -s "$base/data/day.db" && -x "$app/node" ]] || fail '기존 시험 설치를 확인하세요.'
exec 9>"$base/update.lock"
flock -n 9 || fail '업데이트가 이미 진행 중입니다.'
systemctl --user is-active --quiet "$unit" || fail '기존 서비스를 먼저 확인하세요.'
deps=0
for file in package.json pnpm-lock.yaml pnpm-workspace.yaml; do
  cmp -s "$file" "$app/$file" || deps=1
done
# Rollback needs only the newest previous app. Older copies and stage folders
# left by an interrupted update are removed (the lock above is held).
mapfile -t stale < <(ls -1dt "$base"/previous-* 2>/dev/null | tail -n +2)
find "$base" -maxdepth 1 -type d -name 'update.*' -print0 | xargs -0 -r rm -rf --
if (( ${#stale[@]} )); then
  echo "오래된 이전 앱 ${#stale[@]}개 정리"
  rm -rf -- "${stale[@]}"
fi
gib(){ awk -v b="$1" 'BEGIN{printf "%.1fGB", b/1024^3}'; }
avail=$(df -B1 --output=avail "$base" | tail -1)
size=$(du -sb "$app" | cut -f1)
margin=$(( deps ? 3*1024**3 : 1024**3 ))
if (( avail <= size + margin )); then
  echo "여유 공간 $(gib "$avail") · 필요 $(gib $((size + margin))) (앱 복사 $(gib "$size") + 작업 여유 $(gib "$margin"))" >&2
  du -sh "$base"/previous-* "$base"/backups 2>/dev/null >&2 || true
  fail '디스크 여유 공간이 부족합니다. 오래된 백업을 정리하거나 가상 디스크를 늘린 뒤 다시 실행하세요.'
fi
stage=$(mktemp -d "$base/update.XXXXXX")
old="$base/previous-${stage##*.}"
stopped=0
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if (( stopped )); then
    echo '업데이트 중단 · 이전 앱을 다시 시작합니다.' >&2
    if [[ -d "$old" ]]; then
      systemctl --user stop "$unit"
      if [[ -d "$app" ]]; then mv -T "$app" "$stage/failed"; fi
      mv -T "$old" "$app"
    fi
    systemctl --user start "$unit"
  fi
  rm -rf -- "$stage"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
[[ ! -e "$old" ]]
echo '1/3 · 새 앱 빌드 및 PDF 검사'
cp -a --reflink=auto "$app" "$stage/app"
if (( deps )); then
  echo '변경된 패키지 설치 · 기존 서비스는 계속 실행 중입니다.'
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --connect-timeout 15 --max-time 600 https://registry.npmjs.org/pnpm/-/pnpm-11.25.0.tgz -o "$stage/pnpm.tgz"
  (cd "$stage" && printf '%s  pnpm.tgz\n' 33dd0748f27e7916c4f1c8b6943461983e3453b06bbda6312a6280130b4881e5 | sha256sum --check - && tar -xzf pnpm.tgz)
  mv "$stage/app/node_modules" "$stage/old_modules"
  cp package.json pnpm-lock.yaml pnpm-workspace.yaml "$stage/app/"
  (cd "$stage/app" && PATH="$PWD:$PATH" ./node "$stage/package/bin/pnpm.cjs" install --frozen-lockfile --ignore-scripts --store-dir "$stage/store")
fi
cp ./*.js ./*.jsx ./*.css index.html "$stage/app/"
cp deploy/lab/{local.js,register.js,reserve.js} "$stage/app/"
(
  cd "$stage/app"
  export PATH="$PWD:$PATH" CHROME="$PWD/chrome/chrome"
  node build.js
  node --input-type=module <<'JS'
import './server.js';
import {renderPdf,sha256} from './contracts.js';
const text="일터 업데이트 시험";
const bytes=await renderPdf({text,digest:sha256(text)});
if(bytes.subarray(0,5).toString()!=="%PDF-")throw Error("PDF 검사 실패");
JS
)
echo '2/3 · 서비스 일시 중지 및 백업 검증'
stopped=1
systemctl --user stop "$unit"
systemctl --user start "$backup"
mv -T "$app" "$old"
mv -T "$stage/app" "$app"
echo '3/3 · 새 앱 시작 및 로그인 차단 검사'
systemctl --user start "$unit"
for i in {1..15}; do
  if [[ $(curl -s --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:18300/admin/state) == 401 ]] &&
    curl -fsS --noproxy '*' --max-time 3 http://127.0.0.1:18300/web.js | cmp -s - "$app/public/web.js"; then
    stopped=0
    echo "업데이트 완료 · 이전 앱 보관 위치 $old"
    exit 0
  fi
  sleep 1
done
fail '서비스 검증 실패'
