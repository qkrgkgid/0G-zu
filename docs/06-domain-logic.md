# 06. 도메인 로직 — 급여계산 · 연차/사용촉진 · 상시근로자수

- 구현 위치: `packages/payroll-engine`(급여), `packages/labor-rules`(연차·촉진·상시근로자수)
- 원칙: **순수 함수** — DB·API·현재시각에 접근하지 않는다. 법령값(`legal_configs`)과 입력 데이터를 인자로 받고, `{ 결과, 계산근거(calculationBasis), 경고(warnings) }`를 반환한다.
- 모든 로직은 골든 테스트케이스로 검증하며, 법령값 변경 연도별로 테스트를 분리한다.
- ⚠️ 본 문서의 요율·금액은 설계 기준 예시다. 구현 시점의 **고시값으로 seed를 확정**하고, 출시 전 노무사 검수를 받는다.

---

## 1. 법령 기준값 (legal_configs seed 예시)

| key | 2026 예시값 | 출처 |
|---|---|---|
| MINIMUM_WAGE_HOURLY | 10,320원 (월 환산 2,156,880원 / 209h) | 고용노동부 고시 |
| NP_RATE (국민연금) | 총 9.5% = 근로자 4.75% + 사업주 4.75% | 국민연금공단 (단계 인상 반영) |
| HI_RATE (건강보험) | 총 7.19% = 각 3.595% | 보건복지부 |
| LTC_RATE (장기요양) | 건강보험료 × 요율(고시 확인) | 보건복지부 |
| EI_RATE (고용보험 실업급여) | 근로자 0.9% + 사업주 0.9% (+사업주 고용안정 0.25%~) | 고용노동부 |
| WC_RATE (산재) | 업종별 요율, 전액 사업주 부담 | 근로복지공단 |
| INCOME_TAX_TABLE | 근로소득 간이세액표 | 국세청 |
| PUBLIC_HOLIDAYS | 연도별 공휴일 목록 | 인사혁신처 |

---

## 2. 급여계산 엔진 (`packages/payroll-engine`)

### 2.1 급여유형별 계산 파이프라인

세 급여유형은 "월 기준급 산출" 단계만 다르고 이후 파이프라인(통상시급 → 수당 → 공제)은 공유한다.

```text
입력: 근로조건(employment_terms) + 월 근태집계 + 승인 연차 + legal_configs

① 월 기준급 산출
   ANNUAL(연봉제): monthlyBase = 연봉 / 12
   MONTHLY(월급제): monthlyBase = 월급
   HOURLY(시급제):  monthlyBase = Σ(실근로시간 × 시급)   ← 근태가 곧 기본급

② 통상시급 산출
   월급·연봉제: (monthlyBase + 통상임금 포함 고정수당) / 월 소정근로시간
                월 소정근로시간 = (주 소정근로시간 + 주휴 8h 상당) × 365/7/12  (주 40h → 209h)
   시급제: 계약 시급

③ 주휴수당 (시급제·일급제 중심 — 월급/연봉제는 포함 여부 정책값)
   요건: 주 소정근로시간 15h 이상 AND 해당 주 소정근로일 개근
   주 40h: 8h × 통상시급
   40h 미만 단시간: (주 소정근로시간/40) × 8h × 통상시급

④ 법정 가산수당 — 상시근로자수 5인 이상일 때 적용 (5인 미만은 약정 시 옵션)
   연장근로: 연장시간 × 통상시급 × 1.5
   야간근로(22:00~06:00): 야간시간 × 통상시급 × 0.5 (가산분, 중복 가산 합산)
   휴일근로: 8h 이내 × 1.5 / 8h 초과분 × 2.0

⑤ 결근·중도 입퇴사 조정
   월급·연봉제 결근공제 및 일할계산: 정책값(CALENDAR_DAYS | WORKING_DAYS | FIXED_30)
   기본 CALENDAR_DAYS: 월급 × 재직일수 / 해당월 총일수

⑥ 공제
   4대보험: 보수월액 × 근로자 부담 요율 (국민연금 상·하한 적용)
   소득세: 간이세액표(급여구간 × 부양가족수), 지방소득세 = 소득세 × 10%
   기타공제(가불 등): 수동 항목

⑦ 검증·경고
   - 최저임금: 최저임금 산입임금 / 월 소정근로시간 < 최저시급 → CRITICAL
   - 휴게 부족: 4h 이상 근무 30분, 8h 이상 60분 미달 → WARNING
   - 주 52시간 초과 → WARNING
   - 명세서 필수항목 누락 → 발급 차단(BLOCK)

출력: PayslipDraft { items[], grossPay, deductions, netPay, workSummary, calculationBasis, warnings[] }
```

### 2.2 함수 시그니처

```ts
// packages/payroll-engine/src/index.ts
calculateOrdinaryHourlyWage(input: OrdinaryWageInput): OrdinaryWageResult
calculateWeeklyHolidayPay(input: WeeklyHolidayInput): AllowanceResult
calculateOvertimePay / calculateNightPay / calculateHolidayPay(input): AllowanceResult
calculateProratedSalary(input: ProrationInput): AllowanceResult
calculateInsuranceDeductions(input: InsuranceInput, rates: InsuranceRates): DeductionResult
calculateIncomeTax(input: TaxInput, table: TaxTable): DeductionResult
validateMinimumWage(input: MinWageInput, config: MinWageConfig): ValidationResult
validateBreakTime(input: BreakInput): ValidationResult
validatePayslipRequiredFields(draft: PayslipDraft): ValidationResult
composeMonthlyPayroll(input: MonthlyPayrollInput): PayslipDraft   // 전체 파이프라인
```

모든 결과 타입은 `{ amount, calculationBasis: string, warnings: Warning[] }`을 포함한다. `calculationBasis`는 명세서의 법정 "계산방법" 기재에 그대로 사용한다.

### 2.3 근태 → 급여 반영 규칙

- 급여계산은 **마감된 근태(attendance close)**만 입력으로 사용한다. 미마감 시 계산 단계에서 차단.
- 승인된 연차는 유급 처리(소정근로 인정), 무급휴가는 공제 반영.
- 근태 집계(worked/overtime/night/holiday minutes)는 근태 마감 시 확정되어 `attendance_records`에 저장된 값을 사용 — 급여 단계에서 재계산하지 않는다(단일 진실 원천).

---

## 3. 연차 산정 및 사용촉진 자동화 (`packages/labor-rules`)

### 3.1 연차 발생 (근로기준법 제60조, 입사일 기준)

```text
입사 1년 미만: 1개월 개근 시 1일 (최대 11일, 발생일로부터 입사 1년까지 사용)
1년간 80% 이상 출근: 15일
3년 이상 근속: 15일 + (근속연수-1)/2 마다 1일 가산, 최대 25일
1년간 80% 미만 출근: 1개월 개근한 달마다 1일
※ 상시 5인 미만 사업장: 법정 연차 의무 미적용 — 사업장 정책으로 부여 여부 선택
```

- 출근율 산정에 필요한 소정근로일·출근일은 근태 데이터에서 집계한다.
- 부여 결과는 `leave_grants`에 산정 근거(`basis_json`)와 함께 저장.

### 3.2 사용촉진 자동화 (제61조) — 스케줄러 설계

매일 새벽 워커가 전 테넌트 직원을 스캔하여 촉진 단계 도래 여부를 판정하고, 통지 초안을 생성한다.
**발송은 관리자 확인 후 원클릭**(자동발송 옵션 제공)으로 하고, 모든 단계는 `leave_promotions`에 증빙 저장.

```text
[1년 이상 근로자 — 연차 사용기간(1년) 만료 기준]
D-6개월 도래 → 1차 촉진: 잔여연차 서면(전자) 통지 + 사용시기 지정 요구 (10일 이내 회신)
직원 미회신 → D-2개월 전까지 2차 촉진: 회사가 사용시기 지정 통보
완료 시: 미사용 연차 금전보상 의무 면제 요건 충족 (증빙 보관)

[1년 미만 근로자 — 입사 1년 만료 기준 (제61조 2항)]
연차(최초 9일분): 만료 D-3개월 도래 시 1차 촉진 (10일간)
   → 미회신 시 만료 D-1개월 전까지 회사 지정 통보
그 이후 발생분(2일): 만료 D-1개월 도래 시 1차 촉진 (5일간)
   → 미회신 시 만료 D-10일 전까지 회사 지정 통보
```

- 통지 전달: 직원앱 푸시 + 인앱 문서 열람(수신확인 `acknowledged_at` 기록) + 알림톡 백업. 전자적 통지의 유효성 확보를 위해 열람 증적을 필수 저장.
- 직원이 지정한 사용시기는 `leave_requests`(APPROVED) 로 자동 연결.
- 지정일에 출근한 경우 "노무수령 거부 안내" 알림 생성(관리자 액션 아이템) — 미거부 시 보상의무가 유지될 수 있음을 안내.

### 3.3 함수 시그니처

```ts
calculateLeaveEntitlement(input: { hireDate, asOfDate, attendanceRate, closedYears }): LeaveGrantPlan
buildPromotionTimeline(input: { hireDate, leaveYearStart, leaveYearEnd, grants, usages }): PromotionSchedule
// → 각 직원의 촉진 단계별 실행일 목록을 반환, 스케줄러는 오늘 실행분만 집행
```

---

## 4. 상시근로자수 판단 (근로기준법 시행령 제7조의2)

### 4.1 산정식

```text
상시근로자수 = 산정기간(판단 사유 발생일 전 1개월) 동안 사용한 근로자 연인원
             ÷ 같은 기간의 가동일수(사업장 영업일)

연인원: 일별 사용 근로자 수의 합 (고용형태 불문: 정규·기간제·단시간·일용 포함, 파견 제외)
```

### 4.2 예외 규정 (경계 보정)

```text
산정 결과가 기준(예: 5인) 미만이어도,
  일별 인원이 기준 이상인 날이 가동일의 1/2 이상이면 → 적용 사업장으로 판정
산정 결과가 기준 이상이어도,
  일별 인원이 기준 미만인 날이 가동일의 1/2 이상이면 → 적용 제외로 판정
```

### 4.3 시스템 동작

- 데이터 소스: `employees`(재직기간) + `attendance_records`/`work_schedules`(일별 실사용 인원, 가동일)
- 배치: 매일 스냅샷 산정(`headcount_snapshots`) + 법 적용 구간(`UNDER_5 / 5~9 / 10~29 / 30+`) 판정
- 구간 변경 시:
  - `headcount.bracket_changed` 이벤트 발행 → 대시보드 경고 + 알림
  - "달라지는 의무" 안내 (5인 이상: 연장·야간·휴일 가산, 연차, 해고제한 / 10인 이상: 취업규칙 / 30인 이상: 노사협의회 등)
  - 급여엔진·연차엔진의 적용 분기 입력값으로 자동 연결 (단, 급여 확정 시점의 판정값을 스냅샷으로 고정)

```ts
calculateRegularHeadcount(input: {
  basisDate: LocalDate,
  dailyWorkerCounts: { date, count }[],   // 산정기간 일별 사용 인원
  operatingDates: LocalDate[],
  threshold: number,                       // 판단 기준 (5, 10, 30)
}): HeadcountResult  // { average, brackets, exceptionApplied, detail }
```

---

## 5. 4대보험 신고자료 생성 규칙

| 트리거 | 생성 자료 | 비고 |
|---|---|---|
| 직원 입사 (employee.hired) | 자격취득신고 (4개 보험) 초안 | 보수월액 = 계약 기준 보수 |
| 직원 퇴사 (employee.resigned) | 자격상실신고 초안 | 상실사유 코드 입력 유도 |
| 보수 변경 (employment_terms 추가) | 보수월액 변경신고 초안 | 변경 폭 기준 안내 |
| 연 1회 | 보수총액 신고자료 | 급여대장 집계 기반 |

- 산출물: 기관 서식 호환 엑셀 + 요약 PDF. 실제 신고는 사용자가 수행하고 앱에서 "완료" 표기 (EDI 직접 전송은 추후 어댑터).
- 주민등록번호는 신고자료 생성에 필요한 경우에만 수집(동의 기반)·암호화 저장하며, 서식 출력 시에만 복호화한다.

---

## 6. 테스트 기준 (골든 케이스 최소 수량)

| 영역 | 케이스 수 | 예시 |
|---|---:|---|
| 최저임금 검증 (3개 급여유형 × 경계값) | 20 | 월 209h 2,156,880원 → 통과 / 2,100,000원 → 미달 |
| 주휴수당 (풀타임/단시간/15h 미만/결근) | 20 | 주 20h 단시간 → 20/40×8×시급 |
| 가산수당 (연장/야간/휴일/중복, 5인 미만 분기) | 25 | 22~24시 연장+야간 → 1.5+0.5 합산 |
| 일할계산 (월중 입·퇴사 × 3개 정책) | 15 | |
| 4대보험·소득세 공제 | 20 | 국민연금 상·하한 경계 포함 |
| 연차 산정 (1년 미만/80% 미만/가산) | 20 | 입사 2026-03-15 케이스 등 |
| 사용촉진 타임라인 (1년 미만/이상, 회계 경계) | 15 | D-6개월/D-3개월 날짜 산출 정확성 |
| 상시근로자수 (예외규정 양방향) | 15 | 평균 4.8인 + 5인 이상일 60% → 적용 |
| 명세서 필수항목 검증 | 10 | |
| **합계** | **160** | |

- E2E 핵심 시나리오: 가입 → 직원등록 → 계약서명 → (앱)출퇴근 → 연차신청·승인 → 급여계산 → 확정 → 명세서 발송 → (앱)열람 → 급여대장 다운로드 → 취득신고 자료 생성.
