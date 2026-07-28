# 01. 기술스택 및 시스템 아키텍처

- 설계 목표: (1) 영세사업장 HR 도메인 요구사항 충족, (2) 사업 성장에 따른 확장성, (3) 기능 추가·외부 플랫폼/API 연동에 유리한 구조

---

## 1. 설계 원칙

1. **API-First**: 모든 기능은 REST API로 먼저 정의한다(OpenAPI 스펙 자동 생성). 웹·모바일앱·외부 연동이 전부 같은 API를 소비한다. 클라이언트별 전용 로직을 서버에 두지 않는다.
2. **멀티테넌트 SaaS**: 모든 업무 데이터는 `tenant_id`(사업장)로 격리한다. 한 사용자는 여러 사업장에 소속될 수 있다(사업주가 직원이기도 한 경우, 다점포 사업주).
3. **모듈러 모놀리스 → 점진적 분리**: 초기에 마이크로서비스를 만들지 않는다. NestJS 모듈 단위로 도메인 경계를 엄격히 유지하고, 트래픽·조직이 커지면 모듈 단위로 서비스 분리가 가능하게 한다(모듈 간 직접 DB 접근 금지, 서비스 인터페이스 경유).
4. **도메인 로직의 순수 함수화**: 급여계산·연차산정·상시근로자수 판단 등 법령 로직은 `packages/` 하위 순수 TypeScript 패키지로 분리한다. DB·네트워크·현재시각에 의존하지 않아 테스트와 검증이 쉽고, 추후 어떤 런타임(서버, 배치, AI서비스)에서도 재사용 가능하다.
5. **이벤트 기반 확장점**: 도메인 이벤트(직원 입사, 계약 서명, 급여 확정 등)를 내부 이벤트 버스에 발행하고, 알림·웹훅·감사로그가 이를 구독한다. 새 기능(채용, AI)은 이벤트 구독으로 붙인다.
6. **어댑터 패턴으로 외부 연동 격리**: 알림(알림톡/SMS/이메일/푸시), 전자서명, 채용플랫폼, 스토리지 등 외부 서비스는 인터페이스 뒤에 숨긴다. 벤더 교체·추가가 도메인 코드에 영향을 주지 않는다.
7. **법령값 버전관리**: 최저임금·보험요율·세액표는 DB(`legal_configs`)에서 적용기간과 함께 관리한다.

---

## 2. 기술스택

| 영역 | 선택 | 선택 이유 |
|---|---|---|
| Monorepo | pnpm workspace + Turborepo | 서버·웹·앱·공통패키지 간 타입 공유, 빌드 캐시 |
| 언어 | TypeScript (전 영역) | 서버~앱까지 단일 언어, 도메인 타입 공유 |
| Backend | **NestJS** (Fastify adapter) | 모듈 경계, DI, Guard/Interceptor로 RBAC·감사로그 횡단 구현, OpenAPI 자동화 |
| ORM / DB | **Prisma + PostgreSQL 16** | 급여·계약·감사로그 등 정합성 중심 데이터, 마이그레이션 관리 |
| Cache / Queue | **Redis + BullMQ** | PDF 생성, 명세서 발송, **연차촉진 스케줄러**, 상시근로자수 배치 등 비동기·반복 작업 |
| API 스타일 | REST + OpenAPI 3.1 (버저닝 `/api/v1`) | 외부 연동·문서화·클라이언트 코드 생성에 유리 |
| API 클라이언트 | OpenAPI → `packages/api-client` 자동 생성 | 웹·앱이 동일 타입의 클라이언트 사용, 서버 변경 시 컴파일 타임 감지 |
| 사업장 웹 | **Next.js(App Router) + PWA** | PC·모바일 브라우저 동일 제공 + 홈화면 설치. Tailwind CSS + shadcn/ui |
| 직원 앱 | **Expo (React Native) + expo-router** | iOS/Android 단일 코드베이스. GPS(expo-location), WiFi(BSSID 조회 네이티브 모듈), 푸시(expo-notifications) |
| 상태/폼 | TanStack Query + React Hook Form + Zod | 서버상태 캐싱, 입력검증 스키마를 서버 DTO와 공유 |
| 인증 | 자체 이메일/휴대폰 인증 + JWT(Access/Refresh Rotation) | 직원앱은 초대코드+휴대폰 인증 온보딩. 소셜로그인(카카오)은 확장 옵션 |
| 파일 | S3 호환 스토리지(로컬 MinIO) + signed URL | 계약서·명세서 PDF, 증빙 |
| PDF | Playwright HTML-to-PDF (워커에서 실행) | 계약서·명세서 서식을 HTML 템플릿으로 관리 |
| 알림 | 어댑터: 알림톡/SMS(Solapi), Email, FCM/APNs(Expo Push) | 채널 추가·교체 용이 |
| 테스트 | Vitest(단위) + Supertest(API) + Playwright(웹 E2E) + Maestro(앱 E2E, 선택) | 법령 로직은 골든 테스트케이스로 검증 |
| Infra | Docker Compose(로컬) → AWS 서울 리전 또는 NCP | 개인정보 국내 보관, 지연시간 |
| CI/CD | GitHub Actions | lint/test/build/migration 검증 |
| 관측 | Sentry + OpenTelemetry + 구조화 로그 | 급여계산 오류 추적이 핵심 |

### 스택 선택의 확장성 근거

- **NestJS 모듈러 모놀리스**: 초기 운영비 최소(단일 배포) + 성장 시 모듈 단위 분리 경로 확보.
- **PostgreSQL**: RLS·파티셔닝·논리복제 등으로 테넌트 수 증가에 장기 대응. 근태 기록은 월 파티셔닝 대상.
- **BullMQ**: 연차촉진·명세서발송·신고자료 생성 등 "정해진 날짜에 실행되는 노무 업무"가 이 도메인의 본질이라 잡 스케줄러가 1급 구성요소.
- **OpenAPI-First**: 채용플랫폼·세무 프로그램·EDI 등 외부 연동이 로드맵에 있으므로, 처음부터 기계가독 스펙과 웹훅 체계를 갖춘다.

---

## 3. 시스템 아키텍처

```text
[사업장 웹 (Next.js PWA)]     [직원 앱 (Expo iOS/Android)]     [외부 시스템 (채용플랫폼, 세무SW…)]
        |                            |                                |
        |        REST /api/v1  (JWT, X-Tenant-Id)                    | (API Key + Webhook)
        +------------------+---------+--------------------------------+
                           v
                 [API Server - NestJS]
                  ├─ Guard: 인증 → 테넌트 검증 → RBAC
                  ├─ Domain Modules (아래 4절)
                  ├─ Event Bus (내부 도메인 이벤트)
                  └─ Adapters (알림, 서명, 스토리지, 채용)
                           |
        +---------+--------+---------+-----------------+
        v         v                  v                 v
  [PostgreSQL] [Redis/BullMQ]   [S3/MinIO]      [외부 서비스]
   업무 데이터   큐·스케줄러      PDF·파일        알림톡/SMS/Email/Push
                   |
                   v
             [Worker (NestJS standalone)]
              ├─ PDF 생성 (계약서·명세서)
              ├─ 알림 발송
              ├─ 연차 사용촉진 스케줄러 (매일)
              ├─ 상시근로자수 산정 배치 (매일/월)
              └─ 웹훅 딜리버리 (재시도 포함)
```

- API 서버와 워커는 같은 코드베이스(같은 NestJS 앱의 다른 엔트리포인트)로 시작하고, 부하에 따라 별도 스케일한다.

---

## 4. 도메인 모듈

| 모듈 | 책임 | 비고 |
|---|---|---|
| `auth` | 가입, 로그인, 토큰, 초대, 휴대폰 인증 | |
| `tenants` | 사업장 정보, 정책 설정(급여·근태·연차) | |
| `users` | 계정, 역할, 테넌트 멤버십 | |
| `employees` | 직원대장, 인적사항, 비상연락처, 근로조건, **수정요청 승인 워크플로우** | |
| `contracts` | 계약 템플릿, 전자서명, PDF, 버전 | 서명은 어댑터(자체서명 → 추후 공인 전자서명 연동) |
| `attendance` | 출퇴근 기록, 인증정책(GPS/WiFi/무인증), 근무일정, 집계 | 근무지(worksite) 관리 포함 |
| `leaves` | 연차 산정·신청·승인, **사용촉진 자동화** | 촉진은 워커 스케줄러와 협업 |
| `payroll` | 급여실행, 계산, 확정, 급여대장 | 계산은 `packages/payroll-engine` 호출 |
| `pay-statements` | 명세서 생성·발송·열람 | |
| `insurance` | 4대보험 자격취득/상실/보수변경 **신고자료 생성** | EDI 전송은 추후 어댑터 |
| `headcount` | 상시근로자수 산정, 법 적용 구간 판정, 경계 알림 | `packages/labor-rules` 호출 |
| `recruitment` | 채용공고, 지원자 (Phase 3) | 외부 플랫폼 어댑터 |
| `notifications` | 알림 라우팅(푸시/알림톡/이메일), 수신 이력 | |
| `files` | 업로드, signed URL, 다운로드 이력 | |
| `audit` | 감사로그(자동 기록 인터셉터) | |
| `legal-config` | 법령 기준값 버전관리 | |
| `integrations` | API Key, 웹훅 구독·발송, 외부 연동 | Phase 4 정식 오픈 |

---

## 5. 모노레포 구조

```text
zerohr/
  apps/
    api/                    # NestJS API 서버 + 워커 엔트리포인트
      src/modules/...       # 4절의 도메인 모듈
      src/worker.ts         # BullMQ 워커 엔트리
    web/                    # Next.js 사업장전용 웹 (PWA)
    mobile/                 # Expo 직원전용 앱
  packages/
    payroll-engine/         # 급여·수당·공제 계산 순수 함수 (docs/06)
    labor-rules/            # 연차 산정, 사용촉진 일정, 상시근로자수 판단 순수 함수 (docs/06)
    shared/                 # 공통 타입, 상수, Zod 스키마, 유틸
    api-client/             # OpenAPI에서 생성된 typed client (웹·앱 공용)
    ui/                     # 웹 공통 UI 컴포넌트 (shadcn 기반)
  infra/
    docker/                 # docker-compose (postgres, redis, minio, mailhog)
  docs/                     # 본 설계문서
  .github/workflows/
  pnpm-workspace.yaml
  turbo.json
```

---

## 6. 인증·권한 모델

### 6.1 역할(Role)

| Role | 대상 | 권한 요약 |
|---|---|---|
| `OWNER` | 사업주 | 사업장 내 전권 (직원·계약·급여·설정) |
| `HR_ADMIN` | 관리자 | 직원·근태·연차·급여·계약 관리 (사업장 삭제·권한부여 제외) |
| `EMPLOYEE` | 직원 | 본인 데이터만: 근태체크·조회, 명세서, 수정요청, 연차신청 |
| `ADVISOR` | 노무사/세무사 (Phase 4) | 위임된 사업장 자료 열람·다운로드 |
| `PLATFORM_ADMIN` | 서비스 운영자 | 고객 개인정보·급여 기본 열람 금지, 지원 목적 제한 접근 + 사유 기록 |

### 6.2 인증 흐름

- **사업장 사용자**: 이메일+비밀번호 (2FA 확장 가능). 가입 시 사업장 생성 또는 초대 수락.
- **직원(앱)**: 사업주가 직원 등록 → 초대(알림톡/SMS 링크 + 초대코드) → 앱 설치 → 휴대폰 본인확인 → 계정 활성화. 이메일이 없는 근로자를 전제로 휴대폰 번호를 1차 식별자로 사용.
- **토큰**: Access(15분) + Refresh(30일, rotation, 기기별 관리). 앱은 SecureStore, 웹은 httpOnly cookie.
- **테넌트 컨텍스트**: `X-Tenant-Id` 헤더 필수(직원 API 포함). 서버는 토큰의 멤버십과 대조 후 모든 쿼리에 tenant 필터 강제.

---

## 7. 외부 연동 전략 (기능 추가·플랫폼 연동 대비)

1. **공개 API**: 내부 API와 동일한 OpenAPI 스펙에서 파생. 외부용은 API Key(테넌트 단위 발급) + scope 제한.
2. **웹훅**: 도메인 이벤트를 외부로 발행. 서명(HMAC)·재시도(지수 백오프)·발송 이력 저장.
   - 예: `employee.hired`, `contract.signed`, `payroll.confirmed`, `attendance.clocked_in`
3. **채용플랫폼 어댑터** (Phase 3): `JobBoardAdapter` 인터페이스(공고 게시, 지원자 수신 콜백)를 정의하고 플랫폼별 구현체 추가. 자체 채용 기능도 동일 인터페이스의 내부 구현체로 취급.
4. **전자서명 어댑터**: MVP는 자체 서명(서명 이미지 + 타임스탬프 + 해시 + 접속기록)으로 시작, 추후 공인 전자서명 사업자 연동을 같은 인터페이스로 교체.
5. **4대보험 EDI**: `insurance` 모듈이 신고 데이터 모델을 소유하고, 출력 포맷(엑셀/EDI 파일)을 렌더러로 분리 → EDI 연동 승인 후 전송 어댑터만 추가.

---

## 8. 환경·배포

- 환경: `local`(docker-compose) → `staging` → `production`
- 배포 단위: `api`(+worker), `web`은 컨테이너; `mobile`은 EAS Build/Submit + OTA(expo-updates)
- 브랜치 전략: `main`(운영) / `develop`(통합) / `feature/*`
- PR 필수 체크: lint, typecheck, unit test(특히 payroll-engine·labor-rules 100% 통과), prisma migration 검증, build
- 데이터: 국내 리전, DB 저장 시 암호화, 일일 백업 30일 보관, 감사로그 삭제 금지
