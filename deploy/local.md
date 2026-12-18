# 사무실 PC 한 대로 운영하기

외부에서 접속할 근로자에게는 일정한 HTTPS 주소가 필요하다. 사무실 내부 IP만 넣은 문자 링크는 이동통신망에서 열리지 않는다. 이 구성은 사무실 PC 한 대에서 여러 센터를 운영하며 무료 DDNS 하위 도메인과 Caddy의 자동 HTTPS를 사용한다. 주소의 소유와 유지 조건은 DDNS 제공자에게 달려 있다. 독립 .kr 또는 .com 등록비가 포함된 상품은 아니다.

## 먼저 확인할 사항

1. [DuckDNS](https://www.duckdns.org/)의 현재 업무용 이용 조건, 계정 유지·만료 정책 및 회사 보안 정책을 확인한다. 회사가 관리하는 계정으로 이름을 등록하고 로그인 계정의 2단계 인증을 켠다. 계정에 연결된 이름을 변경할 수 있는 갱신 토큰은 암호처럼 보호한다. 등록한 이름과 관리 계정을 장기간 유지해야 기존 계약 링크가 계속 연결된다.
2. 공유기 WAN의 IPv4와 회선의 외부 IPv4가 일치하는지 확인한다. 유동 공인 IPv4도 쓸 수 있다. WAN이 10.x, 172.16~31.x, 192.168.x 또는 100.64~127.x라면 상위 공유기 또는 통신사 NAT를 먼저 확인한다. 통신사 NAT 환경에서는 공인 IPv4 제공 여부와 비용을 문의한다. DDNS만으로는 인바운드 차단을 해결할 수 없다.
3. 기존 Linux PC 또는 전용 Linux 가상 머신에 유선 LAN, DHCP 주소 예약, 절전 해제, 재부팅 후 자동 시작, 보안 업데이트와 정전 대책을 준비한다. 소규모 시작 예시는 2코어 이상, RAM 8GB 이상, SSD 256GB다. 계약서 PDF 동시 생성과 백업 시간에 부하를 실측한다. 성능을 보장하는 최소 사양은 아니다.
4. 공유기와 방화벽에서 TCP 80과 443만 Caddy로 연결한다. 서버 3000은 127.0.0.1 전용으로 유지한다. DMZ 호스트, 공유기 원격 관리, DB, 원격 데스크톱을 인터넷에 열지 않는다. 외부 공개 전 관리자 로그인과 권한을 확인한다. 사무실 Wi-Fi에서만 접속이 안 되면 NAT 루프백이나 내부 DNS를 확인한다.

## 유동 IP 갱신

공유기가 DuckDNS를 지원하면 공유기에서만 갱신해도 된다. 다음은 공유기 기능이 없을 때 Linux systemd에서 5분마다 [DuckDNS 갱신 API](https://www.duckdns.org/spec.jsp)를 호출하는 선택 사항이다. IPv4 자동 감지는 요청이 나가는 회선을 기준으로 하므로 VPN·프록시와 다중 회선에 유의한다. 사용하지 않는 잘못된 AAAA 레코드가 있으면 해결한다.

프로젝트를 /opt/daycenter에 설치한 뒤 관리자 전용 루트 Bash에서 실행한다. 서비스용 계정에는 코드·의존성 읽기와 경로 탐색만 허용한다. 운영 DB, 백업과 daycenter.env는 읽을 수 없어야 한다. 아래 예시 호스트를 본인이 등록한 이름으로 교체한다. 기존 설정 파일이 있으면 덮어쓰지 않는다.

```bash
cd /opt/daycenter
(
  set -eC
  set +x
  umask 077
  getent passwd daycenter-ddns >/dev/null || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin daycenter-ddns
  read -rp '등록한 전체 호스트명 ' domain
  [[ "$domain" =~ ^[a-z0-9-]+\.duckdns\.org$ ]]
  read -rsp 'DuckDNS 토큰 ' token
  [[ "$token" =~ ^[a-fA-F0-9-]{32,64}$ ]]
  printf '%s\n' "$token" > /etc/daycenter-ddns.token
  printf 'DAY_DOMAIN=%s\n' "$domain" > /etc/daycenter-ddns.env
  install -m 0644 deploy/daycenter-ddns.{service,timer} /etc/systemd/system/
  systemctl daemon-reload
  systemctl start daycenter-ddns.service
  systemctl enable --now daycenter-ddns.timer
)
systemctl list-timers daycenter-ddns.timer
journalctl -u daycenter-ddns.service -n 5
```

토큰 파일은 root 소유 0600으로 유지한다. 서비스는 systemd LoadCredential로 읽고 HTTPS 요청에 사용한다. 요청 URL에는 토큰이 포함되므로 디버그 로그와 프록시 로그에 남기지 않는다. IP 변경 직후에는 갱신 대기와 DNS 캐시로 접속이 잠시 끊길 수 있다.

## 연결 시험

- [서버 설치 안내](README.md) 순서에 따라 `PUBLIC_URL`과 발송폰 주소를 동일한 `https://등록한이름.duckdns.org` 형식으로 통일한다. [Caddy 자동 HTTPS](https://caddyserver.com/docs/automatic-https)로 공개 인증서를 발급·갱신한다. DNS 연결 전에는 실제 인증서 발급을 반복하지 않는다.
- Wi-Fi를 끈 휴대폰에서 인증서 경고 없이 관리자 로그인 화면이 열리는지 확인한다. 센터별 대기열을 비운 뒤 시험 수신자 동의를 받고 [발송폰](../android/README.md)을 연결한다. 문자 링크에서 인증, 수락, 한글 PDF 저장을 점검한다.
- `pnpm run check:deploy`는 모의 DDNS 응답, 계산기, 임시 인증서를 사용하는 로컬 HTTPS 시험이다. 실제 도메인을 등록하거나 공인 인증서를 발급하지 않는다. 운영 전 무료 제공 범위와 상업 이용 조건은 다시 확인한다.

## 예상 비용과 운영 한계

[계산기](../docs/cost.html)를 다운로드해 브라우저에서 연다. 실시간 견적이 아닌 예시 단가다. 기존 PC와 인터넷, 업무폰을 재사용하고 무료 DDNS 및 인증서를 가정한다. 추가 소비전력은 콘센트 전력계로 측정하고 전기 단가는 실제 청구 구간에 맞춘다.

| 항목 | 1센터, 하루 계약 20건, 월 22일 |
|---|---:|
| 월평균 전기료 · 15W × 24시간 × 365일 × 200원/kWh ÷ 1,000 ÷ 12 | 2,190원 |
| 원격 백업 월 최소 1달러 · 환율 1,500원 및 부가세 10% 가정 | 1,650원 |
| 월평균 합계 | 3,840원 |
| 첫해 합계 | 46,080원 |

백업은 월 최소 1달러와 GB당 0.03달러 중 큰 금액을 적용한 예산 모델이다. 실제 계약 가격, 전송료, 추가 공인 IP 비용, 장비 교체비, 통신사 장문·분할 요금과 관리 인건비는 별도다. 자동 문자 허용 여부와 요금제를 확인한다. 센터별 동시 연결에는 별도 단말이 필요하다. 계약당 문자 인계 5건 가정 시 센터당 하루 40건만으로 최근 24시간 200건 한도에 도달한다.

가상 한글 계약서 10건을 생성한 표본에서 PDF 평균 109,839바이트, 암호화 DB 증가량은 건당 198,656바이트였다. `node deploy/measure-storage.js`로 재측정할 수 있다. 계산기에는 건당 250KB를 적용한다. 근태, 감사 기록, 문자 이력 증가분은 실제 DB를 보고 조정한다.

**백업은 현재 로컬 전체 복사본이 매일 누적된다.** 1센터 예시에서 첫해 말 운영 DB는 약 1.32GB지만 백업을 정리하지 않으면 작업 공간까지 약 259GB가 필요하다. 로컬 2본·원격 7본은 예산 산정용 보관 계획이다. 원격 전송, 복구 확인, 오래된 사본 정리와 디스크 경보는 운영 전에 별도로 구성한다. 암호화 키는 백업과 분리한다. 개인정보 저장 위치와 보관·파기 정책도 확인한다.
