# 03. API 설계

- Base URL: `/api/v1`
- 스타일: REST + OpenAPI 3.1 (NestJS 데코레이터에서 자동 생성 → `packages/api-client` 코드젠)
- 소비자: 사업장 웹, 직원 앱, (Phase 4) 외부 연동

---

## 1. 공통 규약

### 1.1 인증·컨텍스트

```http
Authorization: Bearer <access_token>
X-Tenant-Id: <tenant_uuid>        # 로그인 후 모든 요청 필수
```

- 서버는 토큰 주체가 해당 테넌트의 멤버인지 검증하고, 역할(RBAC)에 따라 엔드포인트를 제한한다.
- 직원 계정은 본인 `employee_id` 범위 밖 리소스 접근 시 403.
- 외부 연동: `X-Api-Key` (Phase 4, scope 기반).

### 1.2 응답 포맷

```json
{ "data": { }, "meta": { "page": 1, "totalCount": 42 }, "error": null }
```

에러:

```json
{ "data": null, "error": { "code": "ATTENDANCE_GPS_OUT_OF_RANGE", "message": "근무지 반경을 벗어났습니다.", "details": [] } }
```

- 에러코드는 `도메인_사유` 형식의 안정적 식별자로 관리하고 클라이언트가 분기에 사용한다.
- 목록: cursor 또는 page 기반, 기본 20건. 정렬 `?sort=-created_at`.
- 날짜는 `YYYY-MM-DD`, 시각은 ISO8601(+09:00 유지), 금액은 정수(KRW).

### 1.3 멱등성

급여계산·명세서발송·출퇴근체크 등 중복 실행 위험 API는 `Idempotency-Key` 헤더를 지원한다.

---

## 2. Auth

| Method | Endpoint | 사용자 | 설명 |
|---|---|---|---|
| POST | `/auth/register` | 사업주 | 가입 + 사업장 생성 |
| POST | `/auth/login` | 공통 | 이메일 또는 휴대폰 로그인 |
| POST | `/auth/refresh` | 공통 | 토큰 재발급 (rotation) |
| POST | `/auth/logout` | 공통 | 기기 세션 종료 |
| POST | `/auth/phone/request-code` | 직원 | 휴대폰 인증번호 발송 |
| POST | `/auth/phone/verify` | 직원 | 인증번호 확인 |
| POST | `/auth/invitations/accept` | 직원 | 초대코드+휴대폰 인증으로 계정 활성화 |
| GET | `/auth/me` | 공통 | 내 계정 + 소속 테넌트 목록 |

## 3. Tenant (사업장)

| Method | Endpoint | 설명 |
|---|---|---|
| GET/PATCH | `/tenant` | 사업장 정보 조회/수정 |
| GET/PATCH | `/tenant/settings` | 급여·근태·연차 정책 |
| GET | `/tenant/law-profile` | 상시근로자수 기반 법 적용 구간 |
| POST | `/tenant/invitations` | 관리자/직원 초대 발송 |

## 4. Employees (직원정보관리)

| Method | Endpoint | 설명 |
|---|---|---|
| GET | `/employees` | 목록 (검색: 이름/사번/상태/고용형태) |
| POST | `/employees` | 등록 (근로조건 포함 → employment_terms 생성) |
| GET/PATCH | `/employees/:id` | 상세/수정 |
| POST | `/employees/:id/resign` | 퇴사 처리 (→ 4대보험 상실신고 자료 트리거) |
| GET/POST | `/employees/:id/terms` | 근로조건 이력 조회 / 조건 변경(새 이력 추가) |
| GET/PUT | `/employees/:id/emergency-contacts` | 비상연락처 |
| GET | `/employees/:id/history` | 변경이력 (감사로그 뷰) |

### 수정요청 워크플로우

| Method | Endpoint | 사용자 | 설명 |
|---|---|---|---|
| POST | `/me/change-requests` | 직원 | 내 정보 수정요청 생성 |
| GET | `/me/change-requests` | 직원 | 내 요청 목록·상태 |
| GET | `/change-requests?status=PENDING` | 관리자 | 승인 대기 목록 |
| POST | `/change-requests/:id/approve` | 관리자 | 승인 → 반영 + 감사로그 + 푸시 |
| POST | `/change-requests/:id/reject` | 관리자 | 반려 (사유 필수) |

## 5. Contracts (전자계약)

| Method | Endpoint | 설명 |
|---|---|---|
| GET | `/contract-templates` | 템플릿 목록 (플랫폼 기본 + 사업장 커스텀) |
| POST | `/contracts` | 계약서 생성 (직원+템플릿+조건 → DRAFT) |
| GET | `/contracts` , `/contracts/:id` | 목록/상세 |
| POST | `/contracts/:id/preview` | HTML/PDF 미리보기 |
| POST | `/contracts/:id/send` | 서명요청 발송 (앱 푸시 + 알림톡 서명링크) |
| GET | `/sign/:token` | (비인증) 웹 서명 페이지용 계약 조회 |
| POST | `/sign/:token/submit` | (비인증) 웹 전자서명 제출 — 본인확인(휴대폰) 선행 |
| POST | `/contracts/:id/sign` | (직원앱) 전자서명 |
| GET | `/contracts/:id/pdf` | 서명 완료 PDF (signed URL) |
| POST | `/contracts/:id/cancel` | 회수/취소 |

## 6. Attendance (근태)

### 사업장

| Method | Endpoint | 설명 |
|---|---|---|
| GET/POST/PATCH | `/worksites` | 근무지 관리 (GPS 좌표·반경, WiFi 목록) |
| GET/PUT | `/attendance-policies` | 인증정책 (GPS/WIFI/NONE) |
| GET | `/attendance?from&to&employeeId` | 근태 목록/현황 |
| POST | `/attendance/manual` | 수기 입력 (사유 필수) |
| PATCH | `/attendance/:id` | 수정 (사유 필수, 감사로그) |
| POST | `/attendance/close` | 기간 근태 마감 (집계 확정 → 급여 반영 가능 상태) |
| GET | `/attendance/summary?period=YYYY-MM` | 직원별 월 집계 (총/연장/야간/휴일) |
| GET/PUT | `/work-schedules` | 근무일정 관리 |

### 직원 (앱)

| Method | Endpoint | 설명 |
|---|---|---|
| GET | `/me/attendance/context` | 오늘 근무일정 + 적용 인증정책 + 근무지 정보 |
| POST | `/me/attendance/clock-in` | 출근 — body에 인증 증적(GPS 좌표/WiFi BSSID/무인증) |
| POST | `/me/attendance/clock-out` | 퇴근 |
| GET | `/me/attendance?period=YYYY-MM` | 내 근태·근무시간 조회 |
| POST | `/me/attendance/:id/correction-request` | 기록 정정 요청 (관리자 승인) |

clock-in 요청 예:

```json
{
  "method": "GPS",
  "location": { "latitude": 37.5665, "longitude": 126.9780, "accuracyM": 12 },
  "deviceId": "uuid",
  "clientTime": "2026-07-07T09:01:12+09:00"
}
```

서버 검증: 근무지 반경(GPS) / BSSID 일치(WiFi) / 정책상 무인증 허용 여부 → 실패 시 에러 또는 `allow_outside_request` 정책에 따라 소명 기록으로 저장.

## 7. Leaves (연차)

| Method | Endpoint | 사용자 | 설명 |
|---|---|---|---|
| GET | `/leaves/balances` | 관리자 | 직원별 잔여연차 |
| GET | `/me/leaves/balance` | 직원 | 내 잔여연차·부여내역 |
| POST | `/me/leaves/requests` | 직원 | 연차 신청 |
| GET | `/leaves/requests` | 관리자 | 신청 목록 |
| POST | `/leaves/requests/:id/approve\|reject` | 관리자 | 승인/반려 |
| POST | `/leaves/adjustments` | 관리자 | 수동 조정 (사유 필수) |
| GET | `/leaves/promotions` | 관리자 | 사용촉진 대상·진행현황 |
| POST | `/leaves/promotions/:id/send` | 관리자 | 촉진 통지 발송 확정 (자동 생성된 초안 검토 후) |
| POST | `/me/leaves/promotions/:id/acknowledge` | 직원 | 통지 수신확인 |
| POST | `/me/leaves/promotions/:id/plan` | 직원 | 사용시기 지정 제출 (1차 촉진 응답) |

## 8. Payroll (급여)

| Method | Endpoint | 설명 |
|---|---|---|
| POST | `/payroll-runs` | 귀속월 급여실행 생성 (DRAFT) |
| POST | `/payroll-runs/:id/calculate` | 계산 실행 — 근태집계+근로조건+법령값 → 엔진 호출 |
| GET | `/payroll-runs` , `/payroll-runs/:id` | 목록/상세 (직원별 결과·경고 포함) |
| PATCH | `/payroll-runs/:id/payslips/:payslipId` | 개별 항목 수동 조정 (사유 필수) |
| POST | `/payroll-runs/:id/confirm` | 확정 (이후 수정 불가, reopen은 별도 액션+감사로그) |
| POST | `/payroll-runs/:id/statements/issue` | 명세서 생성+발송 (푸시/알림톡, 비동기 잡) |
| GET | `/payroll-runs/:id/ledger` | 급여대장 조회/다운로드 (xlsx/pdf) |
| GET | `/me/payslips` , `/me/payslips/:id` | (직원) 명세서 목록/상세 — 열람 시 viewed_at 기록 |
| GET | `/me/payslips/:id/pdf` | (직원) PDF signed URL |

## 9. Insurance (4대보험)

| Method | Endpoint | 설명 |
|---|---|---|
| GET | `/insurance/reports?status=DRAFT` | 신고자료 목록 (입사·퇴사·조건변경 시 자동 초안 생성) |
| POST | `/insurance/reports/:id/generate` | 서식 파일 생성 (엑셀/PDF) |
| POST | `/insurance/reports/:id/mark-submitted` | 수동 신고 완료 표기 |
| GET | `/insurance/summary?period=YYYY-MM` | 월 보험료 부담 내역 (근로자/사업주) |

## 10. Headcount (상시근로자수)

| Method | Endpoint | 설명 |
|---|---|---|
| GET | `/headcount/current` | 최신 산정 결과 + 법 적용 구간 |
| POST | `/headcount/calculate` | 기준일 지정 수동 산정 |
| GET | `/headcount/history` | 월별 추이 |

## 11. Notifications / Files / Audit

| Method | Endpoint | 설명 |
|---|---|---|
| GET | `/me/notifications` | 인앱 알림함 |
| POST | `/me/devices` | (앱) 푸시 토큰 등록 |
| GET | `/files/:id/download-url` | signed URL 발급 (다운로드 이력 기록) |
| GET | `/audit-logs?resourceType&resourceId` | 감사로그 조회 (OWNER/HR_ADMIN) |

## 12. 웹훅 이벤트 (Phase 4 공개, 내부 이벤트는 Phase 0부터)

| 이벤트 | 발생 시점 |
|---|---|
| `employee.hired` / `employee.resigned` | 입·퇴사 처리 |
| `employee.change_request.created/approved` | 수정요청 흐름 |
| `contract.sent` / `contract.signed` | 전자계약 |
| `attendance.clocked_in` / `attendance.closed` | 근태 |
| `leave.promotion.stage_reached` | 연차촉진 단계 도래 |
| `payroll.calculated` / `payroll.confirmed` / `payslip.issued` | 급여 |
| `headcount.bracket_changed` | 법 적용 구간 변경 (5인/10인/30인 경계) |

페이로드 서명: `X-Webhook-Signature: sha256=HMAC(secret, body)`, 실패 시 지수 백오프 재시도(최대 8회), 발송 이력 저장.
