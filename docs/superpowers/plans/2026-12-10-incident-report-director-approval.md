# 경위서 부장 승인 단계 + 승인 알림 메일 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 경위서 결재를 팀장 → 부장 두 단계로 만든다(같은 사람이면 한 번). 승인 요청·반려·최종 승인은 메일로 알린다.

**Architecture:** 새 상태 `pending_director`와 칼럼 `director_email`을 둔다. 순수 판정은 `approval-flow.ts` 한 곳에 모은다. 지금 단계의 승인자, 팀장 승인 뒤 다음 상태가 여기서 나온다. 액션, 결재 큐, 번들 isApprover가 모두 이 함수를 쓴다. 알림은 `approval-notify.ts`가 조립하고 `sendGraphMail`로 보낸다. 실패해도 전이는 되돌리지 않는다.

**Tech Stack:** Next.js 16 server actions, Supabase(Postgres CHECK·grant), Vitest, Microsoft Graph sendMail

**Spec:** `docs/superpowers/specs/2026-12-10-incident-report-director-approval-design.md`

## Global Constraints

- 상태 값 `pending_director`, 라벨 `부장승인대기`, 배지 톤은 `pending_approval`과 같은 `BADGE_TONE.idle`.
- `director_email`은 authenticated에 grant하지 않는다. 쓰기는 서버(admin client)만 한다.
- 마이그레이션 파일 `supabase/migrations/20261210_incident_reports_director_approval.sql`. **앱보다 먼저 적용한다.**
- 알림 메일:
  - 제목 머리는 `[운영부 상황실]`이고, 참조·첨부는 없다.
  - `MAIL_DRY_RUN=true`면 보내지 않는다.
  - 받는 사람과 보내는 사람이 같으면 보내지 않는다.
  - 실패해도 전이는 유지하고, 활동 로그 msg에 `(알림 메일 실패: …)`를 덧붙인다.
- 알림 링크는 `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/incidents?report=pending`이다. 결과(반려·승인) 메일은 `?report=` 없이 `/dashboard/incidents`로 건다.
- 스냅샷 동결(사고 공유 필드 복사, `approved_at`)은 **최종 승인 때만** 한다.

## Review Focus

1. 배포 전에 이미 `pending_approval`이던 2건: 팀장이 승인하면 backfill된 `director_email`로 부장 단계에 가야 한다. 마이그레이션 원문 테스트로 backfill update가 있는지 확인한다(Task 1).
2. 부장 단계에서 팀장이 승인·반려를 누르는 경우: 권한 오류가 나야 한다(Task 3 테스트).
3. `director_email`이 null인 경위서를 팀장이 승인하는 경우: 바로 승인완료가 되고 활동 로그에 사정을 남긴다(Task 2·3).
4. 메일 발송이 던지거나 실패하는 경우: 승인 결과는 ok여야 한다(Task 4·5).
5. `pending_director`인 경위서는 아직 사고 값을 미러링해야 한다. `isReportLiveMirrored`가 true여야 한다(Task 1).

---

### Task 1: DB·상태 어휘

**Files:**
- Create: `supabase/migrations/20261210_incident_reports_director_approval.sql`
- Create: `src/features/incident-reports/__tests__/director-approval-migration.test.ts`
- Modify:
  - `src/features/incident-reports/schemas.ts`: `REPORT_STATUS_VALUES`, `REPORT_STATUS_LABEL`, `isReportLiveMirrored`, row schema에 `director_email: z.string().email().nullable()`
  - `src/app/dashboard/_components/inspector/list-variants/incident-reports/status.ts`: `STATUS_TONE`
  - `src/app/dashboard/_components/patterns/ListPattern.tsx`: `incidentReportStatus` 유니온
- Test:
  - `src/features/incident-reports/__tests__/schemas.test.ts`
  - `report-live-mirror.test.ts`
  - `src/app/dashboard/_components/inspector/list-variants/__tests__/badge-tone.test.ts`

**Interfaces:**
- Produces:
  - `ReportStatus`에 `"pending_director"`
  - `IncidentReportRow.director_email: string | null`

- [ ] **Step 1: 실패 테스트**
  - 마이그레이션 원문 테스트(`write-lock-migration.test.ts`처럼 파일을 읽어 정규식으로 본다):
    - `begin;`과 `commit;`이 있다.
    - `status in ('draft','pending_approval','pending_director','approved','rejected','sent')` CHECK를 다시 만든다.
      기존 제약을 `drop constraint if exists`로 지운 뒤 다시 만든다. 제약 이름은 `incident_reports_status_check`다.
    - `add column if not exists director_email text`가 있다.
    - `grant update` 문에 `director_email`이 **없다**.
    - backfill이 있다:
      `update public.incident_reports r set director_email = o.email from public.operators o where o.name = r.director_name and o.role = '부장' and coalesce(o.team,'') <> '영업팀' and r.director_email is null`
    - `notify pgrst, 'reload schema'`가 있다.
  - `REPORT_STATUS_LABEL.pending_director === "부장승인대기"`
  - `isReportLiveMirrored("pending_director") === true`
  - `STATUS_TONE.pending_director === BADGE_TONE.idle`
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/incident-reports src/app/dashboard/_components/inspector/list-variants/__tests__/badge-tone.test.ts`
  - 기대: FAIL
- [ ] **Step 3: 구현**
  - 마이그레이션 SQL을 쓰고 위의 상태 맵을 고친다.
  - 실제 CHECK 제약 이름은 운영 DB에서 확인해 맞춘다. Postgres 기본 이름이 `incident_reports_status_check`다.
- [ ] **Step 4: 실행**
  - 명령: 같은 명령 + `npx tsc --noEmit`
  - 기대: PASS. 타입 오류가 나면 상태 Record들에 키를 채운다.
- [ ] **Step 5: 커밋** `feat: 경위서 부장승인대기 상태·부장 메일 칼럼`

### Task 2: 결재선 부장 메일 + 판정 함수

**Files:**
- Create:
  - `src/features/incident-reports/approval-flow.ts`
  - `src/features/incident-reports/__tests__/approval-flow.test.ts`
- Modify:
  - `src/features/incident-reports/queries.ts`: `ApprovalChain.director`에 `email`, `pickApprovalChain`이 채운다
  - `src/features/incident-reports/actions.ts`: `chainColumns`에 `director_email`
- Test:
  - `approval-chain.test.ts`: 부장 email 단언 추가

**Interfaces:**
- Produces (`approval-flow.ts`, `"use server"` 아님, 순수):
  ```ts
  type Stage = { status: ReportStatus; approver_email: string | null; director_email: string | null };
  export function currentApproverEmail(r: Stage): string | null;
  // pending_approval → approver_email, pending_director → director_email, 그 외 null
  export function statusAfterTeamApproval(r: Pick<Stage,"approver_email"|"director_email">): "pending_director" | "approved";
  // director_email 이 null 이거나 approver_email 과 같으면 "approved"
  ```

- [ ] **Step 1: 실패 테스트**
  - `currentApproverEmail`:
    - `pending_approval` → 팀장 메일
    - `pending_director` → 부장 메일
    - `approved` → null
  - `statusAfterTeamApproval`:
    - 다른 사람 → `"pending_director"`
    - 같은 사람 → `"approved"`
    - 부장 null → `"approved"`
  - `pickApprovalChain`: 운영2팀 담당자 + 운영1팀 부장 허승철이면 `director.email`이 허승철 메일이다.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/incident-reports/__tests__/approval-flow.test.ts src/features/incident-reports/__tests__/approval-chain.test.ts`
  - 기대: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행**
  - 명령: 같은 명령 + `npx vitest run src/features/incident-reports`
  - 기대: PASS. 기존 `chainColumns` 단언에 `director_email`이 필요하면 기대값에 추가한다.
- [ ] **Step 5: 커밋** `feat: 경위서 결재선 부장 메일·단계 판정`

### Task 3: 전이 액션·결재 큐·번들

**Files:**
- Modify:
  - `src/features/incident-reports/actions.ts`: `approveIncidentReport`, `rejectIncidentReport`, `revokeApproval`
  - `src/features/incident-reports/queries.ts`: `incidentIdsWithPendingApprovalFor`
  - `src/features/incident-reports/report-bundle-action.ts`: `isApprover`
- Test:
  - `actions.test.ts`
  - `pending-approval.test.ts`
  - `report-bundle-action.test.ts`

**Interfaces:**
- Consumes: `currentApproverEmail`, `statusAfterTeamApproval` (Task 2)

- [ ] **Step 1: 실패 테스트** (각 파일의 기존 mock 방식을 따른다)
  - **approve**
    - `pending_approval` + 팀장 ≠ 부장 → update patch가 `{status:"pending_director"}`다. `approved_at`과 스냅샷이 없고, from이 `["pending_approval"]`다.
    - `pending_approval` + 팀장 = 부장 → `{status:"approved", approved_at, ...snapshot}`
    - `pending_approval` + 부장 null → approved이고, 활동 로그 msg에 `부장 미지정`이 들어간다.
    - `pending_director` + 내가 부장 → approved + 스냅샷, from `["pending_director"]`
    - `pending_director` + 내가 팀장 → `{ok:false, error:"승인 권한이 없습니다."}`
  - **reject**
    - `pending_director` + 내가 부장 → rejected, from `["pending_director"]`
    - `pending_director` + 내가 팀장 → `"반려 권한이 없습니다."`
  - **revoke**
    - approved + 내가 부장(팀장 아님) → ok
  - **결재 큐**
    - `incidentIdsWithPendingApprovalFor("a@x")`가 `or(and(status.eq.pending_approval,approver_email.eq.a@x),and(status.eq.pending_director,director_email.eq.a@x))` 조건으로 조회한다.
  - **번들**
    - `pending_director` 경위서에서 me = 부장이면 `isApprover === true`, me = 팀장이면 false.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/incident-reports`
  - 기대: 새 단언들 FAIL
- [ ] **Step 3: 구현**
  - select에 `status,director_email`을 더한다.
  - 권한은 `currentApproverEmail(rep) === me.email`로 본다.
  - 승인 from은 `[rep.status]`(두 대기 상태 중 하나)이고, 다음 상태는 `statusAfterTeamApproval`로 정한다.
  - 스냅샷은 다음 상태가 approved일 때만 붙인다.
  - 활동 로그 msg:
    - 부장 단계로 넘길 때 `팀장 승인 — 부장 승인 대기`
    - 최종 승인 `최종 승인`
    - 부장 미지정 `팀장 승인 — 부장 미지정으로 바로 승인`
  - 결재 큐는 `.or(...)`를 쓴다.
- [ ] **Step 4: 실행**
  - 명령: `npx vitest run src/features/incident-reports src/app/dashboard/incidents`
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 경위서 팀장→부장 2단계 승인`

### Task 4: 알림 메일 모듈 (Task 2·3과 독립, 병렬 가능)

**Files:**
- Create:
  - `src/features/incident-reports/approval-notify.ts` (`server-only`)
  - `src/features/incident-reports/__tests__/approval-notify.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type ApprovalNoticeKind = "request" | "director-request" | "rejected" | "approved";
  export type ApprovalNotice = {
    kind: ApprovalNoticeKind;
    senderEmail: string;                 // 동작한 사람(본인 메일함)
    to: { email: string; name: string } | null;
    report: { title: string; university: string | null; authorName: string };
    reason?: string;                     // rejected 만
  };
  export function buildApprovalNoticeMail(n: ApprovalNotice): { subject: string; html: string };
  export async function sendApprovalNotice(n: ApprovalNotice): Promise<{ status: "sent" | "dry_run" | "skipped" } | { status: "failed"; error: string }>;
  ```

- [ ] **Step 1: 실패 테스트** (`sendGraphMail` mock)
  - 제목:
    - request → `[운영부 상황실] 경위서 승인 요청 — 한양대학교 결제 오류 안내`
    - director-request → `… 경위서 부장 승인 요청 — …`
    - rejected → `… 경위서 반려 — …`
    - approved → `… 경위서 승인 완료 — …`
  - 대학이 null이면 `— {제목}`만 붙는다.
  - html:
    - 작성자 이름, 반려 사유(rejected), 링크가 들어간다.
    - 요청 종류 링크는 `?report=pending`, 결과 종류는 `/dashboard/incidents`다.
    - 제목과 사유는 HTML 이스케이프된다(`<b>` → `&lt;b&gt;`).
  - send:
    - to null → `skipped`, 호출 0회
    - to = sender → `skipped`
    - `MAIL_DRY_RUN=true` → `dry_run`, 호출 0회
    - 정상 → `sendGraphMail({senderUserId: senderEmail, toEmail, toName, subject, html})`. **cc 키가 없다.**
    - `sendGraphMail`이 `{ok:false,error}`를 반환하거나 throw → `{status:"failed", error}` (던지지 않음)
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/incident-reports/__tests__/approval-notify.test.ts`
  - 기대: FAIL
- [ ] **Step 3: 구현**
  - 본문 HTML은 `mail-template.ts`의 `incidentReportBodyToHtml` 톤을 따른다(sans-serif, 줄바꿈).
- [ ] **Step 4: 실행**
  - 명령: 같은 명령
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 경위서 승인 알림 메일 조립·발송`

### Task 5: 알림 연결 + 화면 + 문서

**Files:**
- Modify:
  - `src/features/incident-reports/actions.ts`: submit·approve·reject 성공 뒤 `sendApprovalNotice`
  - `src/app/dashboard/_components/inspector/list-variants/incident-reports/View.tsx`: 승인·반려 블록 조건
  - `CLAUDE.md`: 사고보고 경위서 결재 문단
- Test:
  - `actions.test.ts`
  - `src/app/dashboard/_components/inspector/list-variants/incident-reports/__tests__/View.test.tsx`

**Interfaces:**
- Consumes: `sendApprovalNotice` (Task 4), `currentApproverEmail` (Task 2)

- [ ] **Step 1: 실패 테스트**
  - **submit 성공** → `sendApprovalNotice`가 `{kind:"request", senderEmail: me.email, to:{email: approver_email, name: approver_name}}`로 호출된다.
    재계산으로 채운 승인자면 그 값을 쓴다. 전이 결과 row에서 읽는다.
  - **팀장 승인 → 부장 단계** → `{kind:"director-request", to: 부장(director_email, director_name)}`
  - **최종 승인** → `{kind:"approved", to: 작성자(author_email, author_name)}`
  - **반려** → `{kind:"rejected", to: 작성자, reason}`
  - `sendApprovalNotice`가 `{status:"failed", error:"x"}` → 결과는 `{ok:true}`이고, 활동 로그 msg가 `(알림 메일 실패: x)`로 끝난다.
  - **View:**
    - `status="pending_director"` + `incidentReportIsApprover` → [승인]·[반려] 버튼이 보인다.
    - `pending_director` + isApprover false → 버튼이 없다.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/incident-reports src/app/dashboard/_components/inspector/list-variants/incident-reports`
  - 기대: FAIL
- [ ] **Step 3: 구현**
  - 알림은 `logActivity` 전에 보내고, 결과를 msg에 반영한다.
  - 메일에 필요한 칼럼(`title`·`recipient_university`·`author_*`·`approver_name`·`director_name`)은 전이 결과 `r.row`에서 읽는다.
  - View는 `(status === "pending_approval" || status === "pending_director") && isApprover`로 고친다.
  - CLAUDE.md에 한 문단을 쓴다:
    - 팀장→부장 2단계, 같은 사람이면 1회, 부장 미지정이면 바로 승인
    - 알림 메일 4종
    - 마이그레이션은 앱 전에 적용
- [ ] **Step 4: 실행**
  - 명령: `npx vitest run src/features/incident-reports src/app/dashboard` + `npm run lint` + `npx tsc --noEmit`
  - 기대: PASS. 전체 vitest의 기존 실패 26건(Node 26 localStorage)은 제외한다.
- [ ] **Step 5: 커밋** `feat: 경위서 승인 알림 연결·부장 승인 버튼`
