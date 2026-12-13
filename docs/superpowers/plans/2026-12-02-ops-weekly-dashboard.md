# 주간업무보고(대시보드) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자 전용 새 메뉴 `/dashboard/ops-weekly-v3` — 주간업무보고를 한 장짜리 대시보드에서 보고·쓰고·제출한다.

**Architecture:** `_screen.tsx` 의 `renderOpsWeekly` 에 판 `"v3"` 를 더하고, 보고서 쪽 본문만 새 `DashboardView` 로 그린다. 숫자·묶음은 새 순수 모듈 `features/ops-weekly/dashboard.ts` 한 곳에서 나오고, 쓰기는 기존 부품(`OverrideControls`·`ManualRow`·`DirectAddPanel`·`ProjectTab`·`SubmitBar`·`saveAreaNote`)을 그대로 쓴다.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-ops-weekly-dashboard-design.md` (배치는 E안 — 2026-12-09 수정. 시안: `~/개발/build/Search/주간업무보고_시안/E_운영콘솔/preview_desktop.png`)

## Global Constraints

- 기존 `ops-weekly`·`ops-weekly-v2` 화면의 동작·모양은 바꾸지 않는다(기존 파일은 export 추가·v3 분기만).
- 서버 action·DB·권한 로직은 새로 만들지 않는다. 바뀌는 서버 쪽은 `OPS_WEEKLY_PATHS` 와 로더 필드 둘(`teamProgress`·`pendingNames`)뿐.
- 하드코딩 색 금지 — 토큰 클래스(`border-line-soft`, `bg-situation-bg`, `bg-paper`, `text-ink`/`text-muted`, `vermilion`). 숫자는 `tabular-nums`. 버튼 호버 `hover:bg-ink hover:text-cream`, 목록 행 호버 `hover:bg-line-soft`.
- 날짜·시각은 `@/lib/kst-format` 또는 기존 `_format.ts` — `Intl.DateTimeFormat` 직접 금지.
- 선택 상태(`tab`·`sub`)는 `history.replaceState`, 모든 패널은 마운트한 채 `hidden`(입력 보존).
- 클라이언트 부품에 `reports` 행·주 행 통째로 넘기지 않는다(이름 배열·숫자만).
- 테스트 먼저(RED 확인) → 구현 → 통과. 로컬 Node 26 의 기존 실패 25건은 기준선(CI 가 기준).

## Review Focus

1. 구분 수집 전 주 — 준비 중이 `—`·`구분 수집 전 · 시작 전 n건`, 기본 하위 탭은 접수 중 (Task 2·5 테스트)
2. 기타 숫자가 뺀 건도 센다 — 휴가 탭에서 뺀 행이 있어도 KPI 가 줄지 않는다 (Task 2 테스트)
3. 같은 서비스 오픈+마감 두 줄 — 표가 두 줄을 그리고 React key 충돌 경고가 없다 (Task 4 테스트)
4. 읽기 전용(남의 보고서·보고 끝난 주·전체 보고서)에서 입력칸·직접 추가·제출이 없다 (Task 6·7·8 테스트)
5. 특이사항 금주만 고치고 blur 해도 (토글로 숨은) 차주 값이 지워지지 않는다(금주·차주 함께 저장) (Task 7 테스트)

---

### Task 1: 메뉴 등록 + v3 판 뼈대

**Files:**
- Modify: `src/features/ops-weekly/constants.ts` (SLUG·PATH 추가, `OPS_WEEKLY_PATHS` 셋)
- Modify: `src/app/dashboard/_data.ts` (v2 항목 바로 아래)
- Modify: `src/app/dashboard/_data/page-meta-config.ts`
- Modify: `src/app/dashboard/_data/sidebar-helpers.ts` (`ADMIN_ONLY_MENU_SLUGS`)
- Modify: `src/app/dashboard/ops-weekly/_screen.tsx` (`OpsWeeklyVariant` 에 `"v3"`, `VARIANT` 항목, `mineByDefault: variant !== "v1"`)
- Create: `src/app/dashboard/ops-weekly-v3/page.tsx` (`renderOpsWeekly("v3", searchParams)`)
- Test: `src/app/dashboard/_data/__tests__/ops-weekly-menu.test.ts`, `src/features/ops-weekly/__tests__/actions.test.ts`

**Interfaces:**
- Produces: `OPS_WEEKLY_V3_SLUG = "ops-weekly-v3"`, `OPS_WEEKLY_V3_PATH = "/dashboard/ops-weekly-v3"`, `OpsWeeklyVariant = "v1" | "v2" | "v3"`. 이 태스크에서 v3 는 v2 와 같은 화면을 그린다(본문 교체는 Task 8).

- [ ] **Step 1: 실패 테스트** — `ops-weekly-menu.test.ts` 에 describe `"주간업무보고(대시보드) 메뉴 등록"`: `slugs.indexOf("ops-weekly-v3") === slugs.indexOf("ops-weekly-v2") + 1`, label `"주간업무보고(대시보드)"`, `adminOnly === true`, `ADMIN_ONLY_MENU_SLUGS.has("ops-weekly-v3")`, `PAGE_META["ops-weekly-v3"].headline.title === "주간업무보고(대시보드)"`. `actions.test.ts` 의 v2 revalidate 단언 옆에 `expect(revalidatePath).toHaveBeenCalledWith("/dashboard/ops-weekly-v3")`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/_data/__tests__/ops-weekly-menu.test.ts src/features/ops-weekly/__tests__/actions.test.ts` → FAIL
- [ ] **Step 3: 구현** — 위 파일들. 메타 description: `"주간업무보고 대시보드 화면입니다. 한 장에서 보고 쓰고 제출합니다 — 다듬는 동안 관리자만 봅니다."`. 사이드바 주석 `// 주간업무보고 대시보드 — 다듬는 동안 관리자만 본다(2026-12-02).`
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS, `npm run typecheck` 통과
- [ ] **Step 5: 커밋** — `feat: 주간업무보고(대시보드) 메뉴 등록 — 관리자 전용`

### Task 2: 대시보드 계산 모듈

**Files:**
- Create: `src/features/ops-weekly/dashboard.ts`
- Test: `src/features/ops-weekly/__tests__/dashboard.test.ts`

**Interfaces:**
- Consumes: `AutoSnapshot`, `ViewItem`, `ManualItem`, `ItemOverride`, `applyOverrides`, `kept` (`merge.ts`), `LeaveItem` (`auto-lists/leave.ts`), `ReportDetail` (`report-queries.ts`), `WriterCandidate`, `ReportRow`, `WRITER_TEAMS`.
- Produces:

```ts
export type DashArea = "application" | "pims" | "leave";
export const DASH_SUBS: { application: readonly ["running","prep","next","other"]; pims: readonly ["thisWeek","nextWeek"]; leave: readonly ["leave","field","score"] };
export type DashDetail = Pick<ReportDetail, "overrides" | "manual" | "projects">;
export type DashboardKpis = {
  application: { running: number; prep: number | null; dev: number | null; test: number | null; unknown: number; opening: number; closing: number; next: number; collected: boolean };
  pims: { thisWeek: number; nextWeek: number };
  projects: { total: number; project: number; tf: number };
  etc: { leave: number; field: number; training: number; score: null };
};
export type DashRow =
  | { kind: "auto"; badge: string; groupKey: string; item: ViewItem }
  | { kind: "leave"; badge: string; item: ViewItem<LeaveItem> }
  | { kind: "manual"; badge: string; item: ManualItem };
export function dashboardKpis(snap: AutoSnapshot, detail: DashDetail): DashboardKpis;
export function dashboardRows(snap: AutoSnapshot, detail: DashDetail, area: DashArea, sub: string): DashRow[];
export function defaultDashSub(area: DashArea): string; // application→"running", pims→"thisWeek", leave→"leave"
export function resolveDashSelection(tab: string | null, sub: string | null): { area: DashArea; sub: string };
export type DayCount = { ymd: string; label: string; opening: number; closing: number }; // label 예 "월 12/7"
export function nextWeekByDay(snap: AutoSnapshot, overrides: ReadonlyMap<string, ItemOverride>, nextWeekStart: string): DayCount[];
export type PlanRow = { key: string; badge: "오픈" | "마감" | "발표"; title: string; subtitle: string; universityType: string | null; at: string | null; owners?: string[] };
export function nextWeekPlan(snap: AutoSnapshot, overrides: ReadonlyMap<string, ItemOverride>): PlanRow[];
export type TeamProgress = { team: string; submitted: number; total: number };
export function teamProgress(writers: readonly WriterCandidate[], reports: readonly ReportRow[]): TeamProgress[];
export function pendingNames(writers: readonly WriterCandidate[], reports: readonly ReportRow[]): string[];
```

규칙(스펙 그대로): 원서접수·합격자 발표는 뺀 건 제외 + 직접 추가(`group_key` 일치). `prep` = collected 면 dev+test(+unknown 이 있으면 unknown) 의 합, 수집 전이면 `null`(이때 `unknown` 은 뺀 건 제외 시작 전 수). `next` = opening+closing. 기타는 **뺀 건도 센다**: `leave` = family `leave` 수, `training` = family `training` 수, `field` = family `field` + `training` + 기타 직접 추가 수. projects 는 `detail.projects` 를 kind 로 센다. `dashboardRows` 배지: prep → `"개발"|"테스트"|"구분 미확인"`, next → `"오픈"|"마감"`, field → `item.kindLabel`, 기타 직접 추가 → `leave_kind ?? "직접"`, 단일 묶음(running·thisWeek·nextWeek·leave·other)은 `""`. `score` 는 `[]`. 행 순서는 원 묶음 순서대로 이어 붙이고 각 묶음에서 자동 → 직접. `resolveDashSelection` 은 모르는 tab 이면 application, 그 area 에 없는 sub 면 기본값, 수집 전 주 기본도 `running`. `nextWeekByDay` 는 `nextWeekStart` 부터 7일, opening·closing 의 뺀 건 제외 항목을 `at` 의 KST 날짜로 세고 토·일은 둘 다 0 이면 뺀다. `teamProgress` 는 `WRITER_TEAMS` 순서, 제출 = `status === "submitted"`. `pendingNames` 는 제출 안 한 작성자 이름(작성 명단 순서).

- [ ] **Step 1: 실패 테스트** (`tab-fixtures.ts` 의 스냅샷 빌더가 있으면 재사용)
  - `"수집된 주 — 준비 중은 개발+테스트, 차주 일정은 오픈+마감, 뺀 건 제외 + 직접 추가"`: dev 2(1건 뺌)+test 1+직접 dev 1 → `prep 3, dev 2, test 1`; opening 2·closing 1 → `next 3`.
  - `"구분 수집 전 — prep·dev·test 는 null, unknown 은 뺀 건 제외 수"`: `devStatusCollected:false`, unknown 4(1건 뺌) → `{ prep: null, unknown: 3, collected: false }`.
  - `"기타는 뺀 건도 센다"`: leave family leave 1(뺌)·field 1·training 1 + 기타 직접 1 → `{ leave: 1, field: 3, training: 1, score: null }`.
  - `"프로젝트·TF 건수"`: project 2·tf 1 → `{ total: 3, project: 2, tf: 1 }`.
  - `"준비 중 행 배지"`: `dashboardRows(...,"application","prep").map(r => r.badge)` → `["개발","개발","테스트","개발"]`(자동 dev 2 → test 1 → … 순서는 dev 자동·dev 직접·test 자동… 원 묶음 순서로 단언).
  - `"기타 직접 추가는 외근·미팅에 leave_kind 배지"`: `leave_kind:"미팅"` → field 행 배지 `"미팅"`, `null` → `"직접"`; leave 탭에는 없다.
  - `"같은 서비스 오픈+마감 — 차주 일정에 두 줄"`: 같은 key 가 opening·closing 에 → next 행 2개, 배지 `"오픈"`,`"마감"`.
  - `"resolveDashSelection — 모르는 값은 기본"`: `(null,null)` → `{application, running}`; `("pims","prep")` → `{pims, thisWeek}`; `("settings","x")` → `{application, running}`.
  - `"nextWeekByDay — KST 날짜, 토일 0 이면 숨김"`: opening at `"2026-12-07T15:30:00Z"` → `ymd "2026-12-08"` opening 1; 결과 길이 5.
  - `"teamProgress·pendingNames"`: 운영1팀 2명(1 submitted)·운영2팀 1명(returned) → `[{운영1팀,1,2},{운영2팀,0,1}]`, pending `[운영1팀 미제출자, 운영2팀 사람]`.
  - `"nextWeekPlan — 오픈·마감·차주 발표, 뺀 건 제외, at 순"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/features/ops-weekly/__tests__/dashboard.test.ts` → FAIL (모듈 없음)
- [ ] **Step 3: 구현** — `dashboard.ts`. KST 날짜는 기존 `week.ts`/`kst-format` 의 KST 변환을 쓴다.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고 대시보드 계산 — 묶음 KPI·행·차주 요일·팀 진행`

### Task 3: 로더 필드 둘

**Files:**
- Modify: `src/app/dashboard/ops-weekly/_load.ts` (`week` 뷰 타입·반환)
- Test: `src/app/dashboard/ops-weekly/__tests__/load-access.test.ts` (기존 목 구성 재사용)

**Interfaces:**
- Consumes: Task 2 `teamProgress`, `pendingNames`.
- Produces: `OpsWeeklyWeekView.teamProgress: TeamProgress[]`(항상), `OpsWeeklyWeekView.pendingNames: string[] | null`(`statusAccess !== null` 일 때만 배열).

- [ ] **Step 1: 실패 테스트** — `"작성자(권한 없음)는 pendingNames null, teamProgress 는 숫자"`, `"관리자는 pendingNames 이름 배열"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/ops-weekly/__tests__/load-access.test.ts` → FAIL
- [ ] **Step 3: 구현** — 이미 읽은 `reports`·`writers` 로 계산. 새 쿼리 금지.
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고 로더에 팀별 제출 수·미제출자 이름`

### Task 4: 합친 목록 표

**Files:**
- Modify: `src/app/dashboard/ops-weekly/_components/AutoGroupSection.tsx` (`AutoTableRow`·`pageOf`·`PAGE_SIZE` export 만)
- Modify: `src/app/dashboard/ops-weekly/_components/LeaveTab.tsx` (`LeaveRow` export 만)
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/GroupedAutoTable.tsx`
- Test: `src/app/dashboard/ops-weekly/__tests__/GroupedAutoTable.test.tsx`

**Interfaces:**
- Consumes: Task 2 `DashRow`.
- Produces: `GroupedAutoTable(props: { rows: DashRow[]; area: DashArea; reportId: string | null; editable: boolean; showOwners: boolean; atLabel: string; emptyText: string })`. 배지 칸은 행 맨 앞(`BADGE_CLASS`), 배지가 전부 `""` 면 칸을 그리지 않는다. 행 렌더는 kind 별로 `AutoTableRow`/`LeaveRow`/`ManualRow` 위임, React key 는 `` `${badge}:${key|id}` ``. 30행 쪽 나누기(`PaginationNav`).

- [ ] **Step 1: 실패 테스트** — `"배지를 행 앞에 그린다"`, `"배지가 모두 빈 묶음은 배지 칸이 없다"`, `"같은 key 오픈·마감 두 줄 — 두 행, key 경고 없음"`(console.error spy 0회), `"31행이면 쪽 나누기"`, `"editable=false 면 빼기 버튼 없음"`, `"빈 목록은 emptyText"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/ops-weekly/__tests__/GroupedAutoTable.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 + `AutoGroupSection.test.tsx`·`LeaveTab.test.tsx` 그대로 PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고 대시보드 합친 목록 표 — 배지로 원 구분`

### Task 5: 상태 줄 · KPI 4장 · 팀별 제출 진행 · 차주 요일 막대

**Files:**
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashStatusLine.tsx`
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashKpiCards.tsx`
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashProgressCards.tsx` (`DashTeamProgress` + `DashDayChart` 두 패널 — 배치상 따로 놓인다)
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/use-dash-selection.ts`
- Test: `src/app/dashboard/ops-weekly/__tests__/DashTop.test.tsx`

**Interfaces:**
- Consumes: Task 2 `DashboardKpis`, `DayCount`, `TeamProgress`, `resolveDashSelection`; 기존 `replaceOpsQuery`·`useOpsQueryValue`(`use-ops-query.ts`).
- Produces:
  - `useDashSelection(): { area: DashArea; sub: string; select: (area: DashArea, sub: string) => void }` — `replaceOpsQuery({ tab, sub })`.
  - `DashStatusLine(props: { mode: "mine" | "all"; ownerName: string | null; reportStatus: ReportStatus | null; returnReason: string | null; autoCount: number; manualCount: number; submittedCount: number; writerCount: number; dutyName: string | null; pendingNames: string[] | null })` — 문구: `작성 중`(draft)·`제출완료`·`다시 작성 요청 — {사유}`, `자동 n건 · 직접 n건`, `제출 n/m`, `당번 {이름}`, all 이고 배열이 있으면 `미제출: a, b`(0명이면 `미제출 없음`), `ownerName` 이 있으면 앞에 `{이름}님의 보고서`.
  - `DashKpiCards(props: { kpis: DashboardKpis; onSelect: (area: DashArea, sub: string) => void; onProjects: () => void })` — 같은 폭 카드 4장(E안). 카드마다 대표 숫자 하나를 크게(원서접수=접수 중 `running`, 합격자=금주, 프로젝트·TF=total, 기타=휴가), 나머지 칸은 아래 작은 숫자 줄. 표의 작은 글씨 그대로. 수집 전이면 준비 중 `—` + `구분 수집 전 · 시작 전 {unknown}건`. 성적산출 칸은 `<div>`(버튼 아님) `연결 전`.
  - `DashTeamProgress(props: { teams: TeamProgress[] })` · `DashDayChart(props: { days: DayCount[] })` — 각자 패널 하나. 막대는 `bg-ink`(제출)·`bg-line-soft`(남음), 요일 막대 오픈 `bg-ink-soft`·마감 `bg-vermilion`, 높이는 최대값 대비 %, 각 막대에 숫자 텍스트.

- [ ] **Step 1: 실패 테스트** — `"KPI 칸 클릭 → onSelect(application, prep)"`, `"프로젝트·TF 카드 → onProjects"`, `"성적산출은 버튼이 아니다"`, `"수집 전 — 준비 중 '—' 와 '구분 수집 전 · 시작 전 3건'"`, `"작은 글씨 '개발 2·테스트 1', '오픈 2·마감 1', '프로젝트 2·TF 1'"`, `"상태 줄 — mine draft: '작성 중' · '자동 12건 · 직접 2건' · '제출 5/9' · '당번 홍길동'"`, `"상태 줄 — all + 이름 배열: '미제출: 가, 나'; null 이면 미제출 문구 없음"`, `"제출 진행 '운영1팀 3/5'"`, `"요일 막대에 '월 12/7' 라벨과 숫자"`, `"useDashSelection.select 가 tab·sub 를 replaceState"`(기존 `search-params-mock.ts`).
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/ops-weekly/__tests__/DashTop.test.tsx` → FAIL
- [ ] **Step 3: 구현** — 카드 그리드 `lg:grid-cols-4`(같은 폭), 좁은 화면 한 줄 하나. 대표 숫자 `text-4xl font-bold tabular-nums`, 작은 칸 줄은 세로 구분선(`border-l border-line-soft`).
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고 대시보드 상단 — 상태 줄·KPI 4장·제출 진행·요일 막대`

### Task 6: 이번 주 업무 카드

**Files:**
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashWorkBoard.tsx`
- Test: `src/app/dashboard/ops-weekly/__tests__/DashWorkBoard.test.tsx`

**Interfaces:**
- Consumes: Task 2 `dashboardRows`, `DASH_SUBS`, `dashboardKpis`; Task 4 `GroupedAutoTable`; Task 5 `useDashSelection`; 기존 `DirectAddPanel`, `directAddGroups`, `appSubStateOf`, `AutoFreezeNotice`.
- Produces: `DashWorkBoard(props: { snapshot: AutoSnapshot; detail: ReportDetail; reportId: string | null; editable: boolean; freezeNotice: boolean; showOwners: boolean })`, 루트 `id="ops-dash-work"`(KPI 클릭 스크롤 목적지, `scroll-mt-4`).
- 구분 버튼 셋 `원서접수 · 합격자 발표 · 기타`, 하위 탭 라벨: `접수 중 · 준비 중 · 차주 일정 · 원서접수 외`(원서접수 외는 직접 추가 건이 있을 때만) / `금주 발표 · 차주 발표` / `휴가 · 외근·미팅 · 성적산출`(성적산출은 `aria-disabled`, 패널 문구 `성적산출 데이터는 아직 연결 전입니다`). 각 탭 옆 숫자는 Task 2 KPI 값. 모든 (구분×하위) 패널을 마운트하고 `hidden`. 수집 전 준비 중 패널은 `개발/테스트 구분이 아직 수집되지 않았습니다 (시작 전 서비스 n건)` + 직접 추가한 dev/test 행만. 일시 칸 이름: 차주 일정 `일시`, 그 외 원서접수 `오픈`, 합격자 `발표`. `[+ 직접 추가]` 는 editable·reportId 있을 때만, 누르면 지금 구분의 `DirectAddPanel` 이 카드 안에 펼쳐진다(다시 누르면 접힘).

- [ ] **Step 1: 실패 테스트** — `"기본은 원서접수 › 접수 중"`, `"주소 tab=leave&sub=field 면 외근·미팅 패널이 보이고 나머지는 hidden"`, `"원서접수 외 탭은 직접 추가 건이 없으면 없다"`, `"성적산출 탭은 비활성"`, `"수집 전 준비 중 안내 문구"`, `"editable=false 면 직접 추가 버튼 없음"`, `"직접 추가 열면 지금 구분 묶음 선택지(합격자 → 금주 발표·차주 발표)"`, `"freezeNotice 면 AutoFreezeNotice"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/ops-weekly/__tests__/DashWorkBoard.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고 대시보드 이번 주 업무 — 구분 셋·묶은 하위 탭·직접 추가`

### Task 7: 특이사항 [금주|차주] 패널

**Files:**
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashNotesBoard.tsx`
- Test: `src/app/dashboard/ops-weekly/__tests__/DashNotesBoard.test.tsx`

**Interfaces:**
- Consumes: `saveAreaNote`(`features/ops-weekly/actions`), `useSave`, `SaveStatus`, `shownProjectKinds`, `AllAreaNotes`, `AllReportsView`.
- Produces: `DashNotesBoard(props: { reportId: string | null; detail: ReportDetail; editable: boolean; all: AllReportsView | null })`.
- 패널 제목 `특이사항`, 머리 오른쪽 토글 `금주 | 차주`(기본 금주, 컴포넌트 로컬 상태 — 주소에 안 싣는다). 줄: `원서접수`(application) · `합격자 발표`(pims) · `프로젝트`(project) · `TF`(tf, `shownProjectKinds(detail)` 에 있을 때만) · `기타`(leave). 영역마다 상태 `{this, next}` 하나, 금주·차주 textarea 를 둘 다 마운트하고 토글이 아닌 쪽은 `hidden`. 어느 칸 blur 든 `saveAreaNote({ reportId, area, thisWeek, nextWeek })` 한 번(값이 원래와 같고 오류 없으면 생략). 추적 키 `note:{reportId}:{area}`, 라벨 `{AREA_TAB_LABEL[area]} 영역 특이사항`(기존 `AreaNotes` 와 같게). 읽기 전용은 글(빈 칸 `—`). `all` 이 있으면 같은 패널에 구분별 `AllAreaNotes`(토글 없음).

- [ ] **Step 1: 실패 테스트** — `"금주 칸만 고쳐 blur → saveAreaNote 가 (숨은) 차주 원래 값과 함께 한 번"`, `"차주 토글 → 차주 textarea 가 보이고 금주는 hidden(값 유지)"`, `"값이 같으면 저장 안 함"`, `"TF 줄은 맡은 TF 가 없으면 없다"`, `"editable=false 면 textarea 없음"`, `"all 이면 사람별 모아보기"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/ops-weekly/__tests__/DashNotesBoard.test.tsx` → FAIL
- [ ] **Step 3: 구현** — 영역 한 줄의 상태·저장을 `useAreaNoteDraft(reportId, area, initial)` 훅(같은 파일)으로.
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고 대시보드 특이사항 패널 — 금주·차주 토글`

### Task 8: DashboardView 조립 + 화면 연결 + 문서

**Files:**
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashPlanTable.tsx`
- Create: `src/app/dashboard/ops-weekly/_components/dashboard/DashboardView.tsx`
- Modify: `src/app/dashboard/ops-weekly/_screen.tsx` (v3 이고 `roleTabOf(tab) === "report"` 이며 snapshot·detail 이 있으면 KPI 줄 + `WeekBody` 대신 `DashboardView`)
- Modify: `CLAUDE.md` (주간업무보고 절에 새 메뉴 한 단락)
- Test: `src/app/dashboard/ops-weekly/__tests__/DashboardView.test.tsx`, `src/app/dashboard/ops-weekly/__tests__/page-dashboard.test.tsx`(기존 `page-kpi-visibility.test.tsx` 의 목 구성 재사용)

**Interfaces:**
- Consumes: Task 2~7 전부, 기존 `ProjectTab`, `ProjectOverview`, `groupEntriesByProject`, `SubmitBar`, `areaCounts`.
- Produces: `DashboardView(props: { view: OpsWeeklyWeekView; snapshot: AutoSnapshot; detail: ReportDetail; path: string })`. 배치(E안): 상태 줄 → KPI 4장 → `lg:grid-cols-3` [이번 주 업무 `lg:col-span-2` | 팀별 제출 진행] → `lg:grid-cols-12` [요일 막대 `col-span-3` | 특이사항 `col-span-4` | 다음 주 계획 `col-span-5`] → 프로젝트·TF(`id="ops-dash-projects"`, 넓은 줄) → 제출. lg 미만은 전부 한 줄 하나. `editable = view.canEdit && view.report !== null && view.all === null`. 제출은 본인 보고서(`viewed.email === actor.email`, `all === null`, report 있음)일 때만 `SubmitBar`. `DashPlanTable(props: { rows: PlanRow[]; showOwners: boolean })`, 아래 문구 `고칠 때는 위 '이번 주 업무'에서 합니다`, 빈 표 `다음 주 일정이 없습니다`. `nextWeekByDay` 의 시작은 `shiftWeek(view.week.week_start, 1)`.

- [ ] **Step 1: 실패 테스트** — DashboardView: `"본인 보고서 — 절 순서대로 보이고 제출완료 버튼이 있다"`, `"전체 보고서 — 입력칸·직접 추가·제출 없음, 프로젝트 모아보기"`, `"남의 보고서 — '{이름}님의 보고서', 제출 없음"`, `"KPI 칸 클릭 → 이번 주 업무가 그 구분으로"`. page-dashboard: `"v3 는 v2 의 KPI 8장(WeeklyKpiRowV2) 대신 대시보드를 그린다"`, `"v3 에서 tab=status 면 기존 본문"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/app/dashboard/ops-weekly/__tests__/DashboardView.test.tsx src/app/dashboard/ops-weekly/__tests__/page-dashboard.test.tsx` → FAIL
- [ ] **Step 3: 구현** — + CLAUDE.md 단락: 메뉴·관리자 전용·구분 넷(기타=휴가·외근·미팅·교육·성적산출)·묶은 세부·쓰기는 기존 부품·숫자는 `dashboard.ts` 한 곳·같은 서비스 두 줄 수용·새 링크는 `path` 필수.
- [ ] **Step 4: 통과 확인** → PASS, 그리고 `npx vitest run src/app/dashboard/ops-weekly src/features/ops-weekly` 전부 PASS
- [ ] **Step 5: 커밋** — `feat: 주간업무보고(대시보드) 화면 조립 — 한 장에서 보고·쓰기·제출`

### Task 9: 전체 검증 + 실제 화면 확인

- [ ] **Step 1:** `/verify` (lint · typecheck · test · e2e · 콘솔) — 기준선 25건 외 실패 0
- [ ] **Step 2:** `npm run dev` 후 `/dashboard/ops-weekly-v3` 를 브라우저로 — 내 보고서·전체 보고서·다음 주(구분 수집 전일 수 있음) 세 상태 스크린샷, 특이사항 한 칸 저장 후 새로 고침해 남았는지, 기존 `/dashboard/ops-weekly-v2` 가 그대로인지
- [ ] **Step 3:** 발견한 문제는 해당 태스크 테스트를 먼저 추가해 고친다. 커밋은 태스크 단위로 이미 됐으므로 PR 은 사용자 지시 후.
