# 02. 데이터베이스 설계

- DB: PostgreSQL 16, ORM: Prisma
- 본 문서는 도메인별 핵심 테이블과 관계를 정의한다. 컬럼 타입은 Postgres 기준.

---

## 1. 공통 컨벤션

- PK: `id uuid default gen_random_uuid()`
- 모든 업무 테이블은 `tenant_id uuid not null` 포함 + `(tenant_id, ...)` 복합 인덱스
- `created_at / updated_at timestamptz` 기본 포함 (아래 표에서 생략)
- 금액: `bigint` (KRW 정수, 원 단위). 시간: 분 단위 `int`
- 소프트삭제 대신 상태(enum) 전환. 감사로그로 이력 보존
- 개인정보 민감 필드(계좌번호, 주민등록번호 뒷자리 등)는 애플리케이션 레벨 필드 암호화(`*_encrypted`)
- 근태·감사로그 등 대용량 테이블은 월 단위 파티셔닝 가능하게 날짜 컬럼 기준 설계

---

## 2. 테넌트·계정

### tenants (사업장)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| name | varchar | 상호 |
| business_number | varchar | 사업자등록번호 (unique) |
| representative_name | varchar | 대표자명 |
| address | text | 사업장 주소 |
| industry_code | varchar | 업종코드 (산재요율 판단용) |
| phone | varchar | 대표 연락처 |
| status | enum | ACTIVE, SUSPENDED, CLOSED |

### tenant_settings (사업장 정책)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK, unique |
| payroll_cutoff_day | int | 급여 산정 마감일 (말일=31) |
| payday | int | 급여 지급일 |
| payday_rule | enum | CURRENT_MONTH(당월), NEXT_MONTH(익월) |
| proration_policy | enum | CALENDAR_DAYS, WORKING_DAYS, FIXED_30 — 일할계산 방식 |
| leave_accrual_basis | enum | HIRE_DATE(입사일, 기본), FISCAL_YEAR(회계연도, 추후) |
| overtime_policy_json | jsonb | 5인 미만 가산수당 약정 적용 여부 등 |
| attendance_policy_json | jsonb | 기본 인증방식, 지각 유예분 등 |

### users (로그인 계정)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| phone | varchar | 휴대폰 (unique, 직원 1차 식별자) |
| email | varchar | 이메일 (nullable, 사업장 사용자 필수) |
| password_hash | varchar | Argon2id (직원앱은 PIN/생체 + 기기 바인딩 가능) |
| name | varchar | 이름 |
| status | enum | ACTIVE, INVITED, SUSPENDED |

### tenant_users (멤버십)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / user_id | uuid | FK, 복합 unique |
| role | enum | OWNER, HR_ADMIN, EMPLOYEE, ADVISOR |
| employee_id | uuid | 직원 계정인 경우 employees 연결 |

### invitations

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK |
| employee_id | uuid | 직원 초대인 경우 |
| role | enum | 부여할 역할 |
| phone / email | varchar | 수신처 |
| code | varchar | 초대코드 (6자리) |
| token | varchar | 링크 토큰 (unique) |
| status | enum | PENDING, ACCEPTED, EXPIRED, REVOKED |
| expires_at | timestamptz | 만료 |

### user_devices (직원앱 기기)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| user_id | uuid | FK |
| platform | enum | IOS, ANDROID |
| device_identifier | varchar | 설치 식별자 |
| push_token | varchar | Expo push token |
| last_seen_at | timestamptz | |

---

## 3. 직원정보

### employees (직원대장)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK |
| employee_no | varchar | 사번 (tenant 내 unique) |
| name | varchar | 성명 |
| birth_date | date | 생년월일 |
| rrn_encrypted | text | 주민등록번호 (4대보험 신고자료용, 암호화, 수집 동의 필수) |
| phone | varchar | 연락처 |
| email | varchar | 이메일 (선택) |
| address | text | 주소 |
| employment_type | enum | REGULAR(정규), FIXED_TERM(계약), PART_TIME(단시간), DAILY(일용) |
| status | enum | ACTIVE, ON_LEAVE, RESIGNED |
| hire_date / resignation_date | date | 입·퇴사일 |
| department / position | varchar | 부서/직책 (선택) |
| bank_code / bank_account_encrypted / bank_holder | | 급여계좌 (계좌 암호화) |

### employee_emergency_contacts (비상연락처)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| employee_id | uuid | FK |
| name / relation / phone | varchar | 이름, 관계, 연락처 |
| priority | int | 우선순위 |

### employment_terms (근로조건 — 이력형)

급여·근로시간 조건은 변경 이력이 급여계산의 근거가 되므로 `effective_from` 기반 이력 테이블로 관리한다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| effective_from | date | 적용 시작일 |
| salary_type | enum | **ANNUAL(연봉제), MONTHLY(월급제), HOURLY(시급제)** |
| base_amount | bigint | 연봉/월급/시급 금액 (salary_type 기준) |
| fixed_allowances_json | jsonb | 고정수당 목록 [{code, name, amount, taxable, includedInMinimumWage}] |
| weekly_contract_hours | numeric(5,2) | 주 소정근로시간 |
| weekly_work_days | numeric(3,1) | 주 소정근로일수 |
| work_schedule_json | jsonb | 요일별 근무시간·휴게 |
| insurance_flags_json | jsonb | 4대보험 가입 대상 여부 {np, hi, ei, wc} |

### employee_change_requests (직원 정보 수정요청 — 앱 발신, 사업주 승인)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| requested_by | uuid | user FK (직원 본인) |
| target | enum | PROFILE, EMERGENCY_CONTACT, BANK_ACCOUNT, ADDRESS |
| changes_json | jsonb | {field: {before, after}} |
| status | enum | PENDING, APPROVED, REJECTED, CANCELLED |
| decided_by / decided_at | uuid / timestamptz | 승인·반려자 |
| reject_reason | text | 반려 사유 |

승인 시 employees/비상연락처에 반영 + 감사로그 기록. 반려·승인 결과는 직원앱 푸시로 통지.

---

## 4. 전자계약

### contract_templates

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | null이면 플랫폼 기본 템플릿 |
| type | enum | STANDARD, PART_TIME, FIXED_TERM, DAILY, ANNUAL_SALARY |
| name | varchar | 템플릿명 |
| body_html | text | 변수 치환용 HTML |
| version | int | 템플릿 버전 |

### contracts

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| template_id | uuid | FK |
| version | int | 동일 직원 차수 (변경계약) |
| period_start / period_end | date | 계약기간 (무기한이면 end null) |
| terms_json | jsonb | 근무장소, 업무내용, 근로시간, 임금조건 등 확정 스냅샷 |
| status | enum | DRAFT, SENT, VIEWED, SIGNED, DECLINED, CANCELLED, TERMINATED |
| sign_token | varchar | 서명 링크 토큰 (앱 미설치 직원 대비 웹 서명) |
| sent_at / viewed_at / signed_at | timestamptz | 상태 시각 |
| pdf_file_id | uuid | 서명 완료 PDF |
| pdf_hash_sha256 | varchar | 위·변조 검증 해시 |

### contract_signatures

| 컬럼 | 타입 | 설명 |
|---|---|---|
| contract_id | uuid | FK |
| signer_type | enum | EMPLOYER, EMPLOYEE |
| signature_image_file_id | uuid | 서명 이미지 |
| signed_at | timestamptz | |
| ip_address / user_agent | | 부인방지 증적 |

---

## 5. 근태·연차

### worksites (근무지 — 인증 기준)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK |
| name | varchar | 지점/매장명 |
| address | text | |
| latitude / longitude | numeric(10,7) | GPS 기준 좌표 |
| gps_radius_m | int | 허용 반경 (기본 100m) |
| wifi_networks_json | jsonb | [{ssid, bssid}] 허용 WiFi 목록 |

### attendance_policies (근태 인증정책)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK |
| worksite_id | uuid | null이면 사업장 공통 |
| method | enum | **GPS, WIFI, NONE(무인증)** — 복수 허용 시 배열 |
| allow_outside_request | boolean | 인증 실패 시 "소명 후 기록" 허용 여부 |
| rounding_minutes | int | 출퇴근 절사 단위 |

### work_schedules (근무일정)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| work_date | date | |
| scheduled_start / scheduled_end | time | 소정 근무시간 |
| break_minutes | int | 휴게 |
| is_holiday | boolean | 휴일 여부 (주휴일·공휴일) |

### attendance_records (출퇴근 기록)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| work_date | date | 파티셔닝 키 후보 |
| clock_in_at / clock_out_at | timestamptz | |
| break_minutes | int | |
| worked_minutes / overtime_minutes / night_minutes / holiday_minutes | int | 집계 결과 (마감 시 확정) |
| source | enum | MOBILE_GPS, MOBILE_WIFI, MOBILE_NONE, WEB_ADMIN(수기), IMPORT |
| status | enum | NORMAL, MISSING_OUT(퇴근 누락), EDITED, PENDING_APPROVAL |
| edited_by / edit_reason | | 수기 수정 증적 |

### attendance_verifications (인증 증적)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| attendance_record_id | uuid | FK |
| direction | enum | IN, OUT |
| method | enum | GPS, WIFI, NONE |
| latitude / longitude / accuracy_m | numeric | GPS일 때 |
| wifi_bssid / wifi_ssid | varchar | WiFi일 때 |
| verified | boolean | 정책 충족 여부 |
| device_id | uuid | user_devices FK |
| mock_location_suspected | boolean | 위치 위조 탐지 플래그 |

### leave_grants (연차 부여)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| grant_type | enum | MONTHLY_UNDER_1Y(1년미만 월단위), ANNUAL(연단위), ADJUSTMENT(수동조정) |
| granted_days | numeric(4,1) | 부여일수 |
| effective_from / expires_at | date | 사용 가능기간 |
| basis_json | jsonb | 산정 근거 (근속, 출근율) |

### leave_requests (연차/휴가 신청)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| leave_type | enum | ANNUAL, HALF_DAY_AM, HALF_DAY_PM, SICK, UNPAID, OTHER |
| start_date / end_date | date | |
| used_days | numeric(4,1) | 차감일수 |
| reason | text | |
| status | enum | REQUESTED, APPROVED, REJECTED, CANCELLED |
| decided_by / decided_at | | |

### leave_promotions (연차 사용촉진 이력 — 법정 증빙)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| leave_year_start / leave_year_end | date | 대상 연차 사용기간 |
| stage | enum | FIRST_NOTICE(1차 촉진), EMPLOYEE_PLAN(직원 사용시기 지정), SECOND_NOTICE(2차 회사지정) |
| remaining_days | numeric(4,1) | 통지 시점 잔여연차 |
| notice_document_file_id | uuid | 통지서 PDF |
| sent_at / acknowledged_at | timestamptz | 발송·수신확인 (직원앱 확인 기록) |
| designated_dates_json | jsonb | 지정된 사용일 |
| status | enum | SCHEDULED, SENT, ACKNOWLEDGED, COMPLETED, FAILED |

---

## 6. 급여

### payroll_runs (급여 실행/마감)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK, (tenant_id, pay_period) unique |
| pay_period | char(7) | 귀속월 YYYY-MM |
| period_start / period_end | date | 산정기간 |
| pay_date | date | 지급일 |
| status | enum | DRAFT → CALCULATED → CONFIRMED → PAID (CANCELLED 분기) |
| totals_json | jsonb | 지급/공제/실지급 합계 |
| confirmed_by / confirmed_at | | 확정 증적 |

### payslips (직원별 명세 헤더)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| payroll_run_id / employee_id | uuid | FK |
| salary_type | enum | 계산 당시 급여유형 스냅샷 |
| gross_pay / total_deductions / net_pay | bigint | |
| work_summary_json | jsonb | 근로일수, 총·연장·야간·휴일 근로시간 (명세서 법정 필수항목) |
| calc_basis_json | jsonb | 계산근거 전체 스냅샷 (엔진 출력) |
| pdf_file_id | uuid | 명세서 PDF |
| issued_at / viewed_at | timestamptz | 발송·열람 (교부의무 증빙) |

### payslip_items (명세 항목)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| payslip_id | uuid | FK |
| kind | enum | EARNING, DEDUCTION |
| code | varchar | BASE, WEEKLY_HOLIDAY, OVERTIME, NIGHT, HOLIDAY, MEAL, BONUS / NP, HI, LTC, EI, INCOME_TAX, LOCAL_TAX, OTHER |
| name | varchar | 표시명 |
| amount | bigint | |
| calculation_method | text | 계산방법 문자열 (법정 기재) |
| taxable | boolean | |

### payroll_ledgers (급여대장)

급여대장은 확정된 payroll_run의 스냅샷 문서로 생성한다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / payroll_run_id | uuid | FK |
| ledger_no | varchar | 대장 번호 |
| snapshot_json | jsonb | 직원×항목 매트릭스 |
| xlsx_file_id / pdf_file_id | uuid | 출력물 |

### insurance_reports (4대보험 신고자료)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / employee_id | uuid | FK |
| report_type | enum | ACQUISITION(취득), LOSS(상실), SALARY_CHANGE(보수월액 변경), ANNUAL_REPORT(보수총액) |
| trigger | enum | HIRED, RESIGNED, TERMS_CHANGED, MANUAL |
| payload_json | jsonb | 신고서식 데이터 |
| file_id | uuid | 서식 출력물 (엑셀/PDF) |
| status | enum | DRAFT, GENERATED, SUBMITTED(수동 처리 표기), VOID |

### headcount_snapshots (상시근로자수 산정)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | FK |
| basis_date | date | 산정 기준일 |
| period_start / period_end | date | 산정기간 (기준일 전 1개월) |
| total_person_days | int | 연인원 |
| operating_days | int | 가동일수 |
| average_headcount | numeric(6,2) | 연인원/가동일수 |
| law_bracket | enum | UNDER_5, FROM_5_TO_9, FROM_10_TO_29, OVER_30 |
| exception_applied | boolean | 시행령 예외규정 적용 여부 |
| detail_json | jsonb | 일별 인원 내역 |

---

## 7. 공통·플랫폼

### legal_configs (법령 기준값 버전관리)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| key | varchar | MINIMUM_WAGE_HOURLY, NP_RATE, HI_RATE, LTC_RATE, EI_RATE, WC_RATE_BY_INDUSTRY, INCOME_TAX_TABLE, PUBLIC_HOLIDAYS … |
| value_json | jsonb | 값 |
| effective_from / effective_to | date | 적용기간 |
| source_name / source_url | | 출처 |

### notifications

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / recipient_user_id | uuid | |
| channel | enum | PUSH, ALIMTALK, SMS, EMAIL, IN_APP |
| template_code | varchar | PAYSLIP_ISSUED, CONTRACT_SIGN_REQUEST, LEAVE_PROMOTION_1ST … |
| payload_json | jsonb | |
| status | enum | QUEUED, SENT, DELIVERED, FAILED, READ |
| sent_at / read_at | | |

### files

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id | uuid | |
| kind | enum | CONTRACT_PDF, PAYSLIP_PDF, LEDGER_XLSX, PROMOTION_NOTICE, SIGNATURE_IMAGE, OTHER |
| storage_key / filename / mime / size_bytes | | |
| hash_sha256 | varchar | 문서 무결성 |
| retention_until | date | 보존기한 (파기 정책) |

### audit_logs (삭제 불가)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| tenant_id / actor_user_id | uuid | |
| action | varchar | EMPLOYEE_UPDATED, PAYROLL_CONFIRMED, CONTRACT_SIGNED, PII_DOWNLOADED … |
| resource_type / resource_id | | 대상 |
| before_json / after_json | jsonb | 변경 전후 |
| ip_address / user_agent | | |
| occurred_at | timestamptz | 파티셔닝 키 후보 |

### api_keys / webhook_subscriptions / webhook_deliveries (연동)

- `api_keys`: tenant_id, key_hash, scopes[], last_used_at, status
- `webhook_subscriptions`: tenant_id, url, secret, event_types[], status
- `webhook_deliveries`: subscription_id, event_type, payload_json, attempt, response_status, status(PENDING/SUCCESS/FAILED), next_retry_at

### (Phase 3) job_postings / job_applications

채용 모듈은 Phase 3에서 상세 설계. 예약: `job_postings`(공고), `job_applications`(지원자), `job_board_links`(외부 플랫폼 연동 매핑). 합격 시 `employees` 생성으로 연결.

---

## 8. 관계 요약 (핵심 경로)

```text
tenants 1─N employees 1─N employment_terms(이력)
employees 1─N contracts 1─N contract_signatures
employees 1─N attendance_records 1─N attendance_verifications
tenants 1─N worksites 1─N attendance_policies
employees 1─N leave_grants / leave_requests / leave_promotions
tenants 1─N payroll_runs 1─N payslips 1─N payslip_items
payroll_runs 1─1 payroll_ledgers
employees 1─N insurance_reports
tenants 1─N headcount_snapshots
users N─M tenants (tenant_users) , tenant_users ─ employees (직원 계정 연결)
```
