# 안드로이드 발송폰 설치 준비

## 서명과 배포

기본 `bash android/build.sh`는 새 시험 키를 사용한다. 운영용은 담당자가 관리하는 전용 키로 서명한다. Android SDK 35, Build Tools 35.0.0, JDK 17 또는 21, Bash와 sha256sum이 필요하다. 아래 명령은 프로젝트 루트에서 실행한다. 공개 저장소, 웹 공개 경로 및 DB 백업에 키와 비밀번호를 넣지 않는다.

신규 앱에 서명 키가 없는 경우에만 보호된 빌드 장비에서 한 번 생성한다. 비밀번호는 터미널에서 입력한다. 키와 복구 정보를 분리해 안전하게 보관한다. 업데이트에는 같은 키가 필요하다.

```bash
umask 077
mkdir -p "$HOME/daycenter-private"
export DAY_KEYSTORE="$HOME/daycenter-private/sms.p12"
export DAY_ALIAS=daycenter
keytool -genkeypair -storetype PKCS12 -keystore "$DAY_KEYSTORE" -alias "$DAY_ALIAS" -keyalg RSA -keysize 3072 -validity 10000
keytool -list -v -keystore "$DAY_KEYSTORE" -alias "$DAY_ALIAS"
```

인증서 SHA-256 지문을 별도 신뢰할 수 있는 기록에 보관한다. 다음 빌드 때도 이 기록과 비교한다. 공개키 지문이나 APK 파일 체크섬과 구분한다.

```bash
read -r -p '기록한 인증서 SHA-256 지문 ' fingerprint
export DAY_CERT_SHA256="${fingerprint//:/}"
export DAY_OUTPUT="$HOME/daycenter-private/release-07"
bash android/build.sh release
(cd "$DAY_OUTPUT" && sha256sum -c SHA256SUMS)
bash android/verify.sh "$DAY_OUTPUT/daycenter-v0.7.apk" "$DAY_CERT_SHA256"
```

출력 경로는 아직 존재하지 않는 새 디렉터리로 지정한다. 서명, 인증서 지문, 정렬, 버전, 권한, 백업 및 평문 통신 검사가 모두 통과해야 APK와 SHA256SUMS를 내보낸다. 실제 업데이트 시에는 버전 코드와 검증 스크립트의 버전도 함께 변경한다.

## 설치와 연결

1. Android 9 이상 전용 단말에 화면 잠금을 설정하고 기본 문자 SIM을 지정한다. 통신사의 자동 발송 허용 조건과 장문·분할 문자 과금을 확인한다.
2. 검증한 APK만 안전하게 전달한다. USB 디버깅을 허용한 관리 장비에서는 `adb install -r "$DAY_OUTPUT/daycenter-v0.7.apk"`로 설치하고 디버깅 권한을 회수한다. 기존 시험 앱의 서명이 다르면 업데이트가 거부된다. 자동 삭제하지 말고 기존 서버 연결과 대기열을 먼저 확인한다.
3. **연결 직후 실제 문자가 발송될 수 있다.** 가상 센터나 빈 대기열로 시작한다. 총괄 관리자가 센터 설정에서 발급한 10자리 코드를 5분 안에 HTTPS 주소와 함께 앱에 입력한다. 문자 보내기와 문자 읽기 권한을 허용하고 발송 시작을 누른다. 문자 읽기를 거부해도 발송은 되지만 근로자 답장이 웹에 넘어가지 않는다. 연결 후 도착한 010 번호 문자만 넘기며, 서버는 등록된 직원의 답장만 90일간 보관한다. 웹과 앱의 기기 지문을 대조한다.
4. 동의한 시험 수신자에게 한 건만 보내 한글·링크·수신 횟수를 확인한다. 결과 불명은 수신 여부부터 확인한다. 앱을 전면에 유지한다. 연결은 12시간 유효하며 분실 시 웹에서 기기 키를 차단한다.
