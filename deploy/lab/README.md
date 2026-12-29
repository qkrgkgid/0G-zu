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

### 재부팅 후 접속이 안 될 때

Hyper-V 기본 스위치는 Windows나 가상 머신을 다시 시작하면 가상 서버에 새 IP를 줄 수 있다. 이전 IP로 접속하면 연결 시간 초과가 난다.

1. Hyper-V 관리자에서 Daycenter-Lab에 연결해 dayadmin으로 로그인한다.
2. `hostname -I`를 실행한다. 첫 번째 `172.` 주소가 Hyper-V 내부 IP다. `100.`으로 시작하는 주소는 Tailscale IP이며 바뀌지 않는다.
3. 접속 도구를 쓰면 `%LOCALAPPDATA%\DaycenterLab\address.txt`를 새 IP로 고치거나 삭제한 뒤 다시 실행한다. PowerShell이면 위 명령의 IP를 바꾼다.
4. 새 IP로 처음 접속하면 서버 지문을 묻는다. 콘솔에서 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`로 지문을 확인해 같을 때만 `yes`를 입력한다.
5. 그래도 안 되면 콘솔에서 `systemctl status ssh --no-pager`로 SSH 서비스를 확인하고, 꺼져 있으면 `sudo systemctl enable --now ssh`로 켠다.

업데이트는 SSH 없이 Hyper-V 콘솔에서도 같은 명령으로 할 수 있다.

**IP가 바뀌지 않게 하려면** Windows PC에도 Tailscale을 설치하고 가상 서버와 같은 회사 계정으로 로그인한 뒤, 바뀌지 않는 Tailscale IP로 접속한다.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18300:127.0.0.1:18300 dayadmin@100.x.x.x
```

`100.x.x.x`는 가상 서버에서 `tailscale ip -4`로 확인한 주소다. Tailscale 연결은 회사 계정의 기기끼리만 열리며 외부에 공개되지 않는다.

웹 포트는 Ubuntu 루프백에만 바인딩한다. 공유기와 포티넷 설정을 변경하지 않는다. 이 단계에서는 외부 사용자 링크와 실제 발송폰을 사용할 수 없다. 외부 휴대폰에서 시험하려면 아래 외부 접속을 설정한다.

## 외부 접속 (Tailscale Funnel)

공유기·포티넷 포트를 열지 않고 외부 휴대폰에서 시험 서버에 접속한다. VM의 Tailscale이 밖으로 연결을 맺고, `https://이름.ts.net`으로 들어온 요청을 127.0.0.1:18300에 전달한다. 인증서는 Tailscale이 발급한다. 웹 포트는 계속 루프백에만 바인딩한다.

먼저 확인한다.

- 회사가 관리하는 Tailscale 계정을 만들고 2단계 인증을 켠다. 업무 목적 사용이 가능한 요금제인지 Tailscale 이용 조건을 확인한다.
- 관리자 로그인 화면이 인터넷에 열린다. 비밀번호와 OTP를 공유하지 않는다. 시험 기간에는 계속 가상 자료만 사용한다.
- 같은 Tailscale 계정에 연결된 다른 기기에서는 VM의 다른 포트(SSH 등)에도 접근할 수 있다. 계정에 업무용 기기만 등록한다.
- VM에서 pkgs.tailscale.com과 Tailscale 서비스로 나가는 HTTPS가 사내 정책으로 막혀 있으면 담당자에게 확인한다.

설치된 시험 서버에서 최신 코드를 받은 뒤 개인 SSH 창에서 실행한다.

```bash
cd ~/daycenter-src && git pull --ff-only origin daily-worker-management && bash deploy/lab/update.sh
bash deploy/lab/public.sh
```

1. `PUBLIC`을 입력하면 Tailscale 공식 저장소에서 패키지를 설치한다. sudo 암호를 묻는다.
2. 화면에 나온 로그인 주소를 Windows 브라우저에서 열어 회사 계정으로 이 VM을 승인한다.
3. 처음 공개할 때 HTTPS 인증서와 Funnel 사용 승인 링크가 나오면 같은 계정으로 승인한다. 승인이 끝나면 명령이 이어진다.
4. `공개 완료 · https://…ts.net` 메시지를 확인한다. 휴대폰 Wi-Fi를 끄고 그 주소에서 관리자 로그인 화면이 인증서 경고 없이 열리는지 확인한다. 처음에는 외부 DNS 반영에 몇 분 걸릴 수 있다.

관리자 계정은 **보안 관리 → 계정 및 세션**에서 웹으로 관리한다. 다른 총괄 관리자나 센터 계정을 초대하고, 비밀번호·인증 앱을 잊은 계정은 재설정 코드를 발급하며, 사용 중지와 삭제도 이 화면에서 한다. labadmin 하나뿐일 때는 다른 총괄 계정을 하나 더 초대해 두면 휴대폰 분실 시에도 서로 재설정할 수 있다.

관리자 로그인의 인증 앱 번호는 총괄 관리자가 **보안 관리 → 로그인 방식**에서 끄고 켤 수 있다. 끌 때는 비밀번호와 인증 앱의 현재 번호를 함께 확인한다. 끄면 모든 관리자 계정이 아이디와 비밀번호만으로 로그인하고, 전체 총괄과 보안 관리에 경고가 표시된다. 외부 접속을 켠 상태에서는 켜 두는 것을 권장한다. 각 계정의 인증 앱 등록은 지워지지 않아 다시 켜면 그대로 사용한다. 꺼진 동안 초대·재설정한 계정은 인증 앱 없이 비밀번호만 등록한다. 다시 켤 때 화면에 인증 앱 미등록 계정이 표시되며, 켠 뒤 그 계정들에 재설정 코드를 발급한다. 켜는 총괄 본인에게 인증 앱이 없으면 켜는 창에서 바로 등록한다.

공개 후 달라지는 점은 다음과 같다.

- 관리자도 새 https 주소로 접속한다. SSH 터널의 http://127.0.0.1:18300 을 열면 새 주소로 이동하고, 이 주소로는 로그인할 수 없다. 기존 브라우저 세션은 종료된다.
- 문자 링크와 휴대폰(SMSGate)이 답장을 보내는 주소가 새 주소로 바뀐다. 답장 주소는 1분 안에 자동으로 다시 등록된다. 공개 전에 만든 문자 링크는 외부에서 열리지 않는다.
- 로그인 시도 제한은 Tailscale이 전달한 접속자 주소별로 적용된다.
- 서버 업데이트(update.sh)는 그대로 실행한다. 공개 설정은 data 옆의 public.env에 남아 유지된다.

```bash
bash deploy/lab/public.sh status   # 공개 주소와 Funnel 상태
bash deploy/lab/public.sh off      # 외부 공개 해제 · SSH 터널 전용으로 복귀
```

해제하면 Funnel 설정을 지우고 public.env를 삭제한 뒤 서비스를 다시 시작한다. Tailscale 프로그램과 로그인은 남는다. 완전히 제거하려면 `sudo tailscale logout` 후 `sudo apt-get remove tailscale`을 실행하고 Tailscale 관리 화면에서 기기를 삭제한다.

실제 운영 장소에서는 [로컬 서버와 무료 DDNS](../local.md)의 공인 IP·Caddy 구성과 비교해 결정한다.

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

패키지 구성이 바뀌면 별도 준비 폴더에서 체크섬을 확인한 pnpm과 잠금 파일로 설치한다. 이 경우 npm 레지스트리 접속이 필요하다. 별도 복사본에서 웹 빌드와 PDF 생성을 확인한 뒤 서비스를 잠시 멈춰 백업한다. 앱 교체 후 로그인 차단과 웹 파일 검사에 실패하면 이전 앱을 다시 시작한다. 전원 차단에는 자동 복구가 보장되지 않는다. 이전 앱은 가장 최근 것 하나만 previous-* 폴더에 남기고 더 오래된 것은 업데이트할 때 지운다. 여유 공간은 패키지 변경이 없으면 앱 크기+1GB, 있으면 앱 크기+3GB가 필요하며, 부족하면 현재 여유와 필요량, 이전 앱·백업 크기를 보여 주고 멈춘다.

전자계약 메뉴에서 모의 계약을 열면 문자나 계약 기록 없이 연습용 PDF를 저장할 수 있다. 실제 출근 요청과 서명 재요청은 문자 대기열을 사용한다. 로컬 시험 주소는 외부 휴대폰에서 열리지 않는다. 외부 접속을 설정하면 공개 주소로 시험한다. 표준 특약과 문자형 전자직인은 총괄 관리자가 등록하고 사업주·서명자가 일치하는 배정 전 근무조에 적용한다. 적용된 특약의 버전은 이후 양식 수정과 별개로 유지된다. 사업주 손서명과 직인은 적용된 근무조의 변경계약에도 사용되므로 위임 범위를 확인한다. 기존 서명본은 바뀌지 않는다. 실제 사용 전 계약 문안, 서명 권한, 본인 확인 및 전자 교부 절차를 검토한다.
