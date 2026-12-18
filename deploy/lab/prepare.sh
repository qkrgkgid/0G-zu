#!/usr/bin/env bash
# Build in a private directory. This stage does not use sudo or access application data.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
base="$HOME/.local/share/daycenter-lab"
mkdir -p "$base"
work=$(mktemp -d "$base/build.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
download() {
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --connect-timeout 15 --max-time 600 "$1" -o "$work/$2"
}
verify() {
  [[ $1 =~ ^[0-9a-f]{64}$ ]]
  (cd "$work" && printf '%s  %s\n' "$1" "$2" | sha256sum --check -)
}
echo '1/3 · Node.js 및 pnpm 확인'
download https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-x64.tar.xz node.tar.xz
verify 4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb node.tar.xz
download https://registry.npmjs.org/pnpm/-/pnpm-11.25.0.tgz pnpm.tgz
verify 33dd0748f27e7916c4f1c8b6943461983e3453b06bbda6312a6280130b4881e5 pnpm.tgz
mkdir "$work/app"
tar -xJf "$work/node.tar.xz" -C "$work/app" --strip-components=2 node-v24.22.3-linux-x64/bin/node
tar -xzf "$work/pnpm.tgz" -C "$work"
export PATH="$work/app:$PATH"
echo '2/3 · PDF 출력 엔진 서명 및 무결성 확인'
repo=https://dl.google.com/linux/chrome/deb
export GNUPGHOME="$work/keys"
mkdir "$GNUPGHOME"
download https://dl.google.com/linux/linux_signing_key.pub key
download "$repo/dists/stable/InRelease" InRelease
gpg --batch --no-autostart --import "$work/key" 2>/dev/null
gpg --batch --no-auto-key-retrieve --status-fd 1 --verify "$work/InRelease" > "$work/status"
grep -Eq '^\[GNUPG:\] VALIDSIG .* EB4C1BFD4F042F6DDDCCEC917721F63BD38B4796$' "$work/status"
download "$repo/dists/stable/main/binary-amd64/Packages" Packages
verify "$(awk 'length($1)==64 && $3=="main/binary-amd64/Packages" {print $1}' "$work/InRelease")" Packages
digest=$(awk '/^Package: / {stable=($2=="google-chrome-stable")} stable && /^SHA256: / {print $2}' "$work/Packages")
download https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb chrome.deb
verify "$digest" chrome.deb
dpkg-deb -x "$work/chrome.deb" "$work/browser"
mv "$work/browser/opt/google/chrome" "$work/app/chrome"
echo '3/3 · 웹 빌드 및 한글 PDF 시험'
cp ./*.js ./*.jsx ./*.css index.html package.json pnpm-lock.yaml pnpm-workspace.yaml "$work/app/"
cp deploy/lab/{local.js,register.js,reserve.js} "$work/app/"
cd "$work/app"
node "$work/package/bin/pnpm.cjs" install --frozen-lockfile --ignore-scripts --store-dir "$work/store"
node build.js
export CHROME="$PWD/chrome/chrome"
node --input-type=module <<'JS'
import {renderPdf,sha256} from './contracts.js';
const text="일터 시험 계약서";
const bytes=await renderPdf({text,digest:sha256(text)});
if(bytes.subarray(0,5).toString()!=="%PDF-")throw Error("PDF 검사 실패");
JS
if [[ -e "$base/app" ]]; then echo '기존 시험 설치를 보존합니다.'; exit 1; fi
cd "$base"
mv -T "$work/app" app
echo '시험용 프로그램 준비 완료'
