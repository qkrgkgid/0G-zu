# Ubuntu 24.04 내부 시험 설치

Hyper-V의 Ubuntu Server 24.04 amd64 전용이다. 설치 권장 여유 공간은 최소 3 GiB다. Ubuntu의 일반 사용자로 SSH에 접속한다. 시험 기간에는 가상 자료만 사용한다. 이 방식은 서버에 로그인할 수 있는 다른 로컬 사용자도 로그인 화면에 접근할 수 있다.

## 준비

업무를 저장하고 가상 머신에서 시각 동기화와 보안 업데이트를 확인한다. 보안 업데이트로 재부팅이 필요하면 VM을 다시 시작하고 SSH로 재접속한다. 웹 서비스 시작과 Hyper-V 가상 머신 자체의 자동 부팅은 별도다.

```bash
timedatectl status
sudo apt-get update && sudo apt-get install -y git ca-certificates
sudo apt upgrade
```

## 설치

신뢰한 개발 브랜치의 커밋을 확인하고 실행한다. 이미 복제한 경우 해당 폴더에서 설치 명령만 다시 실행한다. 설치 프로그램은 기존 앱의 버전을 교체하지 않는다.

```bash
git clone --branch daily-worker-management --single-branch https://github.com/qkrgkgid/0G-zu.git ~/daycenter-src
cd ~/daycenter-src
git log -1 --oneline
bash deploy/lab/install.sh
```

- `INSTALL` 입력 후 필요한 Ubuntu 패키지 설치 및 사용자 서비스 자동 실행 설정에만 sudo를 사용한다. 앱은 일반 사용자 권한으로 실행한다. GitHub, Ubuntu 패키지 저장소, nodejs.org, registry.npmjs.org, dl.google.com 접속이 필요하다. 사내 정책이 차단하면 담당자에게 확인한다. Node와 pnpm은 고정 체크섬으로 검증하고, PDF 출력용 Google Chrome 안정판은 서명된 패키지 목록과 대조해 전용 폴더에만 푼다. 서명 검증 시 Google 지문을 별도로 대조한다. 해당 브라우저의 이용 조건을 확인한다. 시험 앱과 브라우저는 자동 업데이트되지 않는다.
- 관리자 계정은 **labadmin**이다. Ubuntu 로그인과 다른 비밀번호를 두 번 입력한다. 인증 앱에서 설정 키 직접 입력을 선택하고 표시된 비밀 키를 시간 기반으로 등록한다. 앱의 현재 6자리 번호를 입력한다. 비밀번호·비밀 키·번호를 전송하거나 촬영하지 않는다. 등록 후 다음 번호로 로그인한다. 등록 도중 중단하면 같은 설치 명령을 다시 실행한다. 새 키가 나오면 등록하지 못한 이전 키를 사용하지 않는다.
- 최종 성공 메시지까지 확인한다. 등록 키가 터미널 기록에 남으므로 개인 터미널에서만 실행하고 완료 후 창을 닫는다. 설치 시 로그아웃 뒤에도 사용자 서비스가 실행되도록 해당 리눅스 계정에 linger를 활성화한다. 이 설정은 그 계정의 다른 사용자 서비스에도 적용된다.

## Windows에서 접속

[바탕화면 접속 도구 다운로드 및 사용법](../windows/connect/README.md) · 기존 SSH 연결을 확인한 뒤 필요할 때만 새 터널을 연다.

새 PowerShell에서 아래 명령의 IP를 가상 서버의 현재 IP로 바꾼다. SSH 터널이 연결된 창을 열어 둔 채 Windows 브라우저에서 정확히 http://127.0.0.1:18300 을 연다. 창에 아무것도 나오지 않는 것이 정상이다. 종료할 때는 Ctrl+C를 누른다.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18300:127.0.0.1:18300 dayadmin@172.23.94.17
```

웹 포트는 Ubuntu 루프백에만 바인딩한다. 공유기와 포티넷 설정을 변경하지 않는다. 이 단계에서는 외부 사용자 링크와 실제 발송폰을 사용할 수 없다.

## 상태와 보관

```bash
systemctl --user is-active daycenter-lab.service daycenter-lab-backup.timer
systemctl --user list-timers daycenter-lab-backup.timer
loginctl show-user "$USER" -p Linger
df -h /
```

앱과 데이터는 ~/.local/share/daycenter-lab 아래 app, data, backups에 있다. key.env는 암호화 키이며 외부로 보내지 않는다. 백업은 최초 설치와 매일 한국 시간 03시 15분에 같은 가상 디스크에 생성된다. 자동 백업은 DB 크기 두 배와 2 GiB의 여유를 확보하지 못하면 중단한다. 오래된 백업을 자동 삭제하지 않으므로 공간을 점검한다. 운영 전에는 별도 저장소와 키 분리 보관, 보관 만료 및 복구 훈련이 필요하다.

시험을 멈출 때 아래 명령을 실행한다. DB와 키는 유지된다. linger는 다른 서비스에도 영향을 주므로 자동 해제하지 않는다.

```bash
systemctl --user disable --now daycenter-lab-backup.timer daycenter-lab.service
```

## 기존 설치 업데이트

작업을 저장하고 사용자가 없는 시간에 Ubuntu에서 실행한다. 기존 총괄 계정과 OTP 등록은 유지되며 브라우저 세션은 종료된다.

```bash
cd ~/daycenter-src && git pull --ff-only origin daily-worker-management && bash deploy/lab/update.sh
```

패키지 구성이 바뀌면 별도 준비 폴더에서 체크섬을 확인한 pnpm과 잠금 파일로 설치한다. 이 경우 npm 레지스트리 접속이 필요하다. 별도 복사본에서 웹 빌드와 PDF 생성을 확인한 뒤 서비스를 잠시 멈춰 백업한다. 앱 교체 후 로그인 차단과 웹 파일 검사에 실패하면 이전 앱을 다시 시작한다. 전원 차단에는 자동 복구가 보장되지 않는다. 이전 앱은 previous-* 폴더에 남으므로 업데이트 전 디스크 여유를 확인한다.

전자계약 메뉴에서 모의 계약을 열면 문자나 계약 기록 없이 연습용 PDF를 저장할 수 있다. 실제 출근 요청과 서명 재요청은 문자 대기열을 사용한다. 로컬 시험 주소는 외부 휴대폰에서 열리지 않는다. 표준 특약과 문자형 전자직인은 총괄 관리자가 등록하고 사업주·서명자가 일치하는 배정 전 근무조에 적용한다. 적용된 특약의 버전은 이후 양식 수정과 별개로 유지된다. 사업주 손서명과 직인은 적용된 근무조의 변경계약에도 사용되므로 위임 범위를 확인한다. 기존 서명본은 바뀌지 않는다. 실제 사용 전 계약 문안, 서명 권한, 본인 확인 및 전자 교부 절차를 검토한다.
