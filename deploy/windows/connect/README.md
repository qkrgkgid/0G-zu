# 일터 · Windows 내부 시험 서버 접속 1.0

[ZIP 다운로드](https://raw.githubusercontent.com/qkrgkgid/0G-zu/daily-worker-management/deploy/windows/connect/DaycenterConnect-1.0.zip)

1. Hyper-V에서 Daycenter-Lab을 켜고 Ubuntu가 시작될 때까지 기다립니다. 이 도구는 가상 머신 전원을 켜지 않습니다.
2. ZIP 압축을 풀고 DaycenterConnect.exe만 바탕화면으로 옮깁니다. 관리자 권한 없이 더블클릭합니다.
3. 기존 Windows 기본 OpenSSH 연결이 확인되면 브라우저만 엽니다. 이때 기존 연결 창은 유지합니다. 확인이 안 되는 다른 프로그램이 18300 포트를 쓰고 있으면 아무것도 종료하지 않고 중단합니다.
4. 연결이 없으면 최초 한 번 Ubuntu의 사설 IPv4 주소를 입력합니다. Hyper-V 가상 컴퓨터 안에서 hostname -I 명령으로 확인할 수 있습니다. SSH 창의 password 질문에는 Ubuntu dayadmin 비밀번호를 입력합니다. 화면에 글자가 나타나지 않는 것이 정상입니다.
5. 접속 창을 유지합니다. 연결되면 기본 브라우저에서 http://127.0.0.1:18300/ 이 열립니다. 웹 로그인은 labadmin, 일터 관리자 비밀번호, 인증 앱의 현재 번호를 사용합니다. 업무를 마치면 웹에서 로그아웃한 뒤 연결 창을 닫습니다.

## 연결되지 않을 때

- 위 주소의 일터 화면 응답과 로그인 전 접근 차단을 확인합니다. IP는 새 연결 성공 후에만 %LOCALAPPDATA%\DaycenterLab\address.txt 에 저장합니다. 비밀번호·OTP를 파일에 입력하지 마세요. IP가 바뀌면 이 파일을 메모장에서 수정하거나 삭제한 후 다시 실행하세요.
- Windows 기본 OpenSSH에 이미 등록되어 있는 서버 키만 허용합니다. 새 IP인 경우 가상 머신 콘솔에서 ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub 로 확인한 지문과 첫 연결 시 표시되는 ED25519 지문을 대조하세요. 지문 불일치 경고가 나오면 중단하세요.
- Windows 11 x64와 기본 OpenSSH 클라이언트가 필요합니다. 코드 서명이 없는 시험용 도구입니다. 보안 정책으로 실행이 차단되면 보호 기능을 해제하지 말고 기존 [PowerShell 수동 연결 방법](../../lab/README.md)을 사용하세요.
- Linux의 Mono 환경에서 주소 검증과 HTTP 서비스 판별을 시험했습니다. Windows의 포트 소유 프로세스 확인, 콘솔 암호 입력, 기본 브라우저 실행은 Windows에서 추가 검증이 필요합니다. 동봉한 source 폴더에서 build.cmd로 빌드할 수 있습니다.
