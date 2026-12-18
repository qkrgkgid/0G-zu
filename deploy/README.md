# 단일 서버 배포와 복구

[보유 PC와 무료 하위 도메인으로 설치하기](local.md)

이 설정은 Linux systemd, Caddy 2, 로컬 SQLite 한 개를 사용한다. 실제 도메인과 인증서, 서버 계정, DB 키는 포함하지 않는다. 운영 전 격리 서버에서 가상 데이터로 리허설한다.

## 도메인 없이 모의 배포

프로젝트 루트에서 Node.js 24.22 이상, pnpm 11, Caddy 2, OpenSSL과 /usr/bin/chromium을 준비한다. Caddy가 PATH에 없으면 CADDY에 실행 파일의 절대 경로를 넣는다.

```sh
pnpm install --frozen-lockfile
pnpm run check:deploy
```

매번 임시 디렉터리와 별도 키를 사용한다. 설정 덮어쓰기, DB 누락, 총괄 미등록, 잘못된 키, 백업 경로의 권한·중첩을 검사한다. 실제 서버와 Caddy를 임의의 로컬 포트에서 실행한다. 자체 서명 시험 인증서로 예시 하위 도메인 daycenter-example.duckdns.org를 검증하며 외부 DNS나 공인 인증서를 사용하지 않는다. 관리자 로그인과 보안 쿠키, 모의 기기 서명과 희망일 조사 문자 인계, 재인계 차단, 로그아웃, 백업과 격리 복구를 확인한다. 시험 DB와 인증서는 종료 시 제거한다. 실제 휴대폰, 실회선, 시스템 서비스 자동 시작은 별도 검증한다.

## 설치

1. 시스템 경로에 Node.js 24.22 이상과 pnpm 11, /usr/bin/chromium, 한글 Noto Sans CJK 글꼴을 준비한다. 로그인 불가능한 전용 시스템 계정과 그룹 daycenter를 만든다. /opt/daycenter에 프로젝트를 배치하고 빌드 계정에서 아래 명령을 실행한다. 웹 서비스 계정에는 코드와 빌드 결과에 대한 읽기 및 디렉터리 탐색 권한만 부여한다.

   ```sh
   pnpm install --frozen-lockfile
   pnpm build
   pnpm test
   pnpm run check
   ```

2. 루트 소유 0600 파일 /etc/daycenter.env에 DAY_KEY와 PUBLIC_URL 두 변수만 설정한다. DAY_KEY는 백업과 별도 보관하는 64자리 무작위 16진수다. PUBLIC_URL은 경로와 끝 슬래시가 없는 실제 HTTPS 원점이다. 임시 암호와 인증 앱 등록 키는 저장하지 않는다.

   신규 설치라면 다음과 같이 관리자의 비공개 디렉터리에 무작위 키와 도메인별 사이트 설정을 생성할 수 있다. 예시 도메인은 실제 소문자 도메인으로 교체한다. 기본 HTTPS 포트만 지원한다. 기존 DB에는 원래 키를 계속 사용한다.

   ```sh
   umask 077
   config=$(mktemp -d)
   node deploy/setup.js init https://work.example.com "$config"
   sudo test ! -e /etc/daycenter.env && sudo install -o root -g root -m 0600 "$config/daycenter.env" /etc/daycenter.env
   sudo test ! -e /etc/caddy/daycenter.caddy && sudo install -o root -g root -m 0644 "$config/daycenter.caddy" /etc/caddy/daycenter.caddy
   ```

   기존 파일이 있거나 명령이 실패하면 진행을 멈추고 기존 설정을 확인한다. 키를 별도 암호화 저장소에 보관한 후 임시 사본을 정리한다. Caddy에는 사이트 설정만 제공한다.

3. 아래 명령은 프로젝트 루트에서 관리자 권한으로 실행한다. 백업 경로는 별도 보호된 볼륨을 권장한다.

   ```sh
   install -d -o daycenter -g daycenter -m 0700 /var/lib/daycenter /var/backups/daycenter
   install -m 0644 deploy/daycenter.service deploy/daycenter-backup.service deploy/daycenter-backup.timer /etc/systemd/system/
   systemctl daemon-reload
   ```

4. 전용 계정의 비공개 관리 터미널에서 DAY_DATA=/var/lib/daycenter 를 export하고 같은 DAY_KEY를 안전하게 주입한다. 신규 설치 시 프로젝트 README의 총괄 등록 명령을 실행한다. 기존 설치는 서버를 정지하고 검증한 DB를 먼저 옮긴다. 서비스의 DAY_DATA와 관리 명령의 경로를 일치시킨다.
   최초 총괄 등록은 예를 들어 아래처럼 비공개 루트 Bash 터미널에서 진행할 수 있다. 환경 파일은 위 도구로 생성한 신뢰할 수 있는 파일만 사용한다. 키와 비밀번호가 출력되지 않게 명령 추적을 끈다.

   ```bash
   (
     set -e
     set +x
     export DAY_DATA=/var/lib/daycenter
     export DAY_KEY=$(sed -n 's/^DAY_KEY=//p' /etc/daycenter.env)
     read -rs -p '총괄 계정 새 비밀번호 ' NEW_PASSWORD
     export NEW_PASSWORD
     runuser -u daycenter --preserve-environment -- node security.js add admin01 owner
   )
   ```

   출력된 개인 인증 앱 키를 즉시 등록한다. systemd 시작 전 검사는 운영 경로·권한, 기존 DB 복호화와 무결성, 활성 총괄 계정, 필수 웹 파일과 Chromium을 확인한다. DB 크기에 따라 검사 시간이 길면 서비스 시작 제한 시간을 조정한다.

5. 위에서 사이트 설정을 생성했다면 /etc/caddy/Caddyfile 최상위에 `import /etc/caddy/daycenter.caddy`를 한 번 추가하고 전체 설정을 검증 후 다시 로드한다. 직접 설정할 경우 Caddy의 DAY_DOMAIN을 PUBLIC_URL의 호스트명으로 설정하고 deploy/Caddyfile의 사이트 블록을 적용한다. Caddy의 환경에서 caddy validate로 검증한다. DNS와 TLS를 구성하고 외부에서 3000번 포트에 접근하지 못하도록 한다. 동일 호스트의 프록시만 신뢰하며 프록시에서 클라이언트가 보낸 X-Forwarded-For를 덮어쓴다. 인증 헤더와 본문을 로그에 남기지 않는다.
6. 아래 명령으로 시작하고 로그인, 권한 차단, 계약서 PDF 한글 출력, 백업 경로와 단말 연결을 점검한다.

   ```sh
   systemctl enable --now daycenter.service daycenter-backup.timer
   systemctl start daycenter-backup.service
   systemctl list-timers daycenter-backup.timer
   journalctl -u daycenter-backup.service -n 20
   ```

매일 한국 시간 03시 15분에 백업한다. 타이머가 정지 중이면 재개한 뒤 누락분을 한 차례 실행한다. SQLite 검사와 복호화에 성공한 파일만 day.db로 게시한다. incomplete.db는 사용하지 않는다. 디스크 여유, 작업 실패와 최신 성공 시각을 감시한다. 원격 사본과 백업 만료·파기는 별도 정책으로 관리한다.

## 복구 연습

1. 외부 접속을 차단한 별도 환경에서 같은 DAY_KEY를 주입한다. 보호된 기존 디렉터리를 두 번째 경로로 지정한다.

   ```sh
   node security.js restore /protected/day-XXXXXX/day.db /isolated
   ```

2. 출력된 새 restore- 디렉터리를 DAY_DATA로 지정한다. 원본 백업과 서비스 DB는 변경되지 않는다. 복구본은 모든 계정을 제거하고 발송폰을 해제한다. 조사·계약 링크를 폐기하고 미응답 요청과 예약을 종료하며 발송을 중지한다. 인계 중이던 문자는 결과 불명으로 보존한다.
3. node security.js centers 및 node security.js audit로 대조한다. 백업 이후 파기한 개인정보를 다시 제거하고 복구 시점 이후의 지급·계약 변경과 차단 기기를 대조한다. 새 총괄과 필요 직무 계정을 발급하고 서명본 PDF와 급여를 검증한다.
4. 실제 전환 시 서비스와 타이머 및 실행 중인 백업을 정지하고 기존 데이터 디렉터리를 별도 보전한다. 복구본을 새 /var/lib/daycenter/day.db로 설치하고 소유자와 권한을 확인한다. 기존 저널 파일을 섞지 않는다. 재시작 후 필요 시 계약서를 재교부하고 발송폰 연결과 대기열을 확인한 뒤 발송 중지를 해제한다.

### 웹 백업과 복구 점검

서비스 파일은 `DAY_BACKUP_DIR`과 `ReadWritePaths`에 /var/backups/daycenter를 지정한다. 기존 설치에서는 이 디렉터리의 소유자와 권한(0700)을 확인하고 변경한 유닛을 다시 로드한 후 서비스를 재시작한다. 웹에서 백업할 필요가 없으면 두 설정을 제거한다. 웹 서버가 쓸 수 없는 별도 저장소에도 백업을 보관하고 암호화 키를 분리한다.

총괄 관리자는 **보안 관리**에서 백업을 생성하고 무결성을 검사한 다음 격리 복구를 시험한다. 복구본에는 관리자 계정이 없고 문자 발송이 중지된다. 실제 전환은 운영 DB를 별도 보존하고 서비스를 중지한 상태에서 담당자가 검증한 복구본으로 진행한다. 계정 재등록과 발송폰 재연결 후 대기열을 검토하고 발송을 재개한다.
