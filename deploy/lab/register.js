import { account, base32, localVault, totp } from "./security.js";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

if (!process.stdin.isTTY || !process.stdout.isTTY)
  throw Error("개인 SSH 터미널에서만 가능합니다.");
const store = localVault();
try {
  const existing = store.accounts();
  if (existing.length) {
    if (!existing.some((u) => u.role === "owner" && !u.disabled))
      throw Error("계정 상태를 확인하세요.");
    console.log("기존 관리자 계정 유지");
  } else {
    const owner = account(
      "labadmin",
      readFileSync(3, "utf8").replace(/\n$/, ""),
    );
    const io = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      console.log(
        "인증 앱에 직접 입력 · 일터 labadmin · 시간 기반 SHA1, 6자리, 30초",
      );
      console.log("비밀 키 (공유 금지)", base32(owner.seed));
      const code = await io.question("인증 앱에 표시된 6자리 번호 입력 > ");
      const now = Math.floor(Date.now() / 30000);
      if (code !== totp(owner.seed, now))
        throw Error(
          "번호 불일치. 시간 동기화를 확인하고 설치를 다시 실행하세요.",
        );
      owner.last = now;
      store.add(owner);
      console.log("labadmin 등록 완료. 로그인은 다음 번호를 사용하세요.");
    } finally {
      io.close();
    }
  }
} finally {
  store.close();
}
