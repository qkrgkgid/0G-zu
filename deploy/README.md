# 단일 서버 배포와 복구

이 설정은 Linux systemd, Caddy 2, 로컬 SQLite 한 개를 사용한다. 실제 도메인과 인증서, 서버 계정, DB 키는 포함하지 않는다. 운영 전 격리 서버에서 가상 데이터로 리허설한다.

## 설치

1. 시스템 경로에 Node.js 24.22 이상과 pnpm 11, /usr/bin/chromium, 한글 Noto Sans CJK 글꼴을 준비한다. 로그인 불가능한 전용 시스템 계정과 그룹 daycenter를 만든다. /opt/daycenter에 프로젝트를 배치하고 빌드 계정에서 아래 명령을 실행한다. 웹 서비스 계정에는 코드와 빌드 결과에 대한 읽기 및 디렉터리 탐색 권한만 부여한다.

   ```sh
   pnpm install --frozen-lockfile
   pnpm build
   pnpm test
   pnpm run check
   ```

2. 루트 소유 0600 파일 /etc/daycenter.env에 DAY_KEY와 PUBLIC_URL 두 변수만 설정한다. DAY_KEY는 백업과 별도 보관하는 64자리 무작위 16진수다. PUBLIC_URL은 경로와 끝 슬래시가 없는 실제 HTTPS 원점이다. 임시 암호와 인증 앱 등록 키는 저장하지 않는다.
3. 아래 명령은 프로젝트 루트에서 관리자 권한으로 실행한다. 백업 경로는 별도 보호된 볼륨을 권장한다.

   ```sh
   install -d -o daycenter -g daycenter -m 0700 /var/lib/daycenter /var/backups/daycenter
   install -m 0644 deploy/daycenter*.service deploy/daycenter-backup.timer /etc/systemd/system/
   systemctl daemon-reload
   ```

4. 전용 계정의 비공개 관리 터미널에서 DAY_DATA=/var/lib/daycenter 를 export하고 같은 DAY_KEY를 안전하게 주입한다. 신규 설치 시 프로젝트 README의 총괄 등록 명령을 실행한다. 기존 설치는 서버를 정지하고 검증한 DB를 먼저 옮긴다. 서비스의 DAY_DATA와 관리 명령의 경로를 일치시킨다.
5. Caddy의 DAY_DOMAIN을 PUBLIC_URL의 호스트명으로 설정하고 deploy/Caddyfile의 사이트 블록을 적용한다. Caddy의 환경에서 caddy validate로 검증한다. DNS와 TLS를 구성하고 외부에서 3000번 포트에 접근하지 못하도록 한다. 동일 호스트의 프록시만 신뢰하며 프록시에서 클라이언트가 보낸 X-Forwarded-For를 덮어쓴다. 인증 헤더와 본문을 로그에 남기지 않는다.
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
