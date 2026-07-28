# ZeroHR (가칭) — 영세사업장 인사관리·채용 플랫폼

영세사업장을 위한 HR SaaS. 근로계약 전자계약, 직원정보관리, 근태관리(GPS/WiFi/무인증), 연차관리(사용촉진 자동화), 급여관리(연봉·월급·시급제, 4대보험 신고자료, 급여대장), 상시근로자수 판단을 제공하고 채용·노무·AI 서비스로 확장한다.

## 서비스 구분

- **사업장전용 서비스**: 웹브라우저(PC·모바일) + PWA — 모든 환경 동일 기능
- **직원전용 서비스**: 모바일앱 전용 (Expo/React Native) — 근태체크·조회, 급여명세서 조회, 정보 수정요청(사업주 승인)

## 설계문서 (source of truth)

| 문서 | 내용 |
|---|---|
| [docs/00-overview-roadmap.md](docs/00-overview-roadmap.md) | 제품 정의, 기능 범위, 단계별 로드맵 |
| [docs/01-architecture.md](docs/01-architecture.md) | 기술스택, 시스템 아키텍처, 모노레포 구조, 외부 연동 전략 |
| [docs/02-database.md](docs/02-database.md) | 데이터베이스 설계 |
| [docs/03-api.md](docs/03-api.md) | API 규약·엔드포인트·웹훅 |
| [docs/04-business-web.md](docs/04-business-web.md) | 사업장전용 웹 기능·화면 명세 |
| [docs/05-employee-app.md](docs/05-employee-app.md) | 직원전용 모바일앱 명세 |
| [docs/06-domain-logic.md](docs/06-domain-logic.md) | 급여계산·연차/사용촉진·상시근로자수 로직 |
| [docs/07-security-privacy.md](docs/07-security-privacy.md) | 보안·개인정보·감사 |

## 기술스택 요약

pnpm + Turborepo 모노레포 / NestJS + Prisma + PostgreSQL + Redis(BullMQ) / Next.js(PWA, 사업장 웹) / Expo(직원 앱) / OpenAPI 기반 typed api-client 공유

## 참고

- `legacy/`: 과거 검토용 명세서 보관 (현 설계에서 사용하지 않음)
- 법령 기준값(최저임금, 4대보험 요율 등)은 코드가 아닌 DB(`legal_configs`)에서 버전관리한다.
