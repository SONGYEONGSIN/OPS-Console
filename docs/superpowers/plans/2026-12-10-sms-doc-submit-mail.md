# 내부관리자 '학교 제출서류 발송' Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `03. 학교별 제출 서류`의 통합 PDF를 목록으로 관리한다. 회사 PC Claude 판독으로 서류 구성·순서·발급기한을 검증하고, 서버가 재정렬한다. 통과한 파일만 세종에 메일로 보내고 `완료/제출완료/…`로 옮긴다.

**Architecture:**
- 상태는 새 표 `sms_doc_submissions`(Teams 파일 id 단위)에 둔다.
- 판정 기준과 판정 함수는 `features/sms-sender/submit/` 한 곳에 둔다(`submit-rules.ts`·`judge.ts`).
- 폴러는 읽기만 한다. claim·보고 API가 판정하고, 재정렬(pdf-lib)과 폴더 이동은 서버가 Graph로 한다.
- 발송은 새 헬퍼 `sendGraphMailWithLargeAttachment`(초안 + 업로드 세션)로 한다.

**Tech Stack:** Next.js 16 server actions/route handlers, Supabase, Microsoft Graph(drive·mail), `pdf-lib`(새 의존성), Claude Agent SDK(회사 PC), Vitest

**Spec:** `docs/superpowers/specs/2026-12-10-sms-doc-submit-mail-design.md`

## Global Constraints

- **쪽 순서:** 위임장 → 신청서 → 법인인감증명서 → 사업자등록증 → 이용증명원 → 신분증 → 재직증명서 → [선택·기타] → 위탁계약서(날인 둘 1장, 맨 끝)
- **필수 6종:** 위임장, 신청서, 사업자등록증, 이용증명원, 재직증명서, 위탁계약서
- **조건부(없으면 경고):** 법인인감증명서, 신분증
- **발급기한:** 이용증명원 1개월, 법인인감증명서 3개월, 재직증명서 3개월. 오늘 = KST
- **받는 사람 고정:** `tpals101228@sejongnetworks.com`(윤세민), `bumm73@sejongtelecom.net`(이승범). 추가는 허용한다
- **참조 고정:** `ys1114@jinhakapply.com`(송영신). 이이화는 자동 참조하지 않는다
- **폴더 경로:**
  - 루트: `SMS_ROOT_PATH`(`내부관리자/01. SMS 발신번호 사전등록`)
  - 목록 폴더: `DOCS_FOLDER`(`03. 학교별 제출 서류`)
  - 원본 보관: `99. 이전 자료/제출서류 원본`
  - 통과 후: `완료/검토완료`
  - 발송 후: `완료/제출완료/{접수|PIMS|접수+PIMS}`
- `MAIL_DRY_RUN=true`면 메일·이동 없이 기록만 남긴다(`status='sent'` 대신 `dry_run` 표시는 `sent_message_id=null` + `error='dry_run'`로 기록).
- 권한은 `canViewMenu("internal-admin", me)`다(기존 sms-sender actions와 같은 판정).
- 상태 값은 `unverified | queued | verifying | passed | failed | sent`다.

## Review Focus

1. **검증 뒤 파일이 바뀐 경우:** 발송 시 현재 eTag ≠ `verified_etag`이면 막는다(Task 7 테스트).
2. **발급일 경계:** 1/31 발급 이용증명원은 2/28(또는 29)까지 유효, 다음 날 실패다. 발급일을 못 읽으면 실패다(Task 1).
3. **같은 이름 파일이 대상 폴더에 이미 있음:** 기존 파일을 `99. 이전 자료/제출서류 원본`으로 먼저 옮기고 덮어쓰지 않는다(Task 3·7).
4. **폴러가 죽어 `verifying`에 10분 넘게 묶임:** 다시 claim할 수 있어야 한다(Task 5).
5. **xlsm `_학교`에 학교가 없거나 접수·PIMS 둘 다 꺼짐:** 메일은 `sent`, 이동만 실패로 표시한다(Task 7).

---

### Task 1: 판정 기준 + `judgeSubmission` (순수) — 병렬 가능

**Files:**
- Create:
  - `src/features/sms-sender/submit/submit-rules.ts`
  - `src/features/sms-sender/submit/judge.ts`
- Test: `src/features/sms-sender/submit/__tests__/judge.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // submit-rules.ts
  export const SUBMIT_DOC_ORDER = ["위임장","신청서","법인인감증명서","사업자등록증","이용증명원","신분증","재직증명서","위탁계약서"] as const;
  export type SubmitDoc = (typeof SUBMIT_DOC_ORDER)[number];
  export const OPTIONAL_DOCS = ["종사자수증빙","초과등록사유서"] as const;
  export type PageKind = SubmitDoc | (typeof OPTIONAL_DOCS)[number] | "기타";
  export const REQUIRED: readonly SubmitDoc[];      // 6종
  export const CONDITIONAL: readonly SubmitDoc[];   // ["법인인감증명서","신분증"]
  export const VALIDITY_MONTHS: Partial<Record<SubmitDoc, number>>; // 이용증명원 1, 법인인감증명서 3, 재직증명서 3
  // judge.ts
  export type PageRead = { page: number; kind: PageKind; issueDate: string | null; bothSeals?: boolean }; // page 1-based, issueDate YYYY-MM-DD
  export type Judgement = {
    verdict: "passed" | "failed";
    failures: string[];        // 사람이 읽는 사유
    warnings: string[];
    reorder: number[] | null;  // 새 순서(1-based 원래 쪽 번호), 지금 순서와 같으면 null
  };
  export function judgeSubmission(pages: PageRead[], todayKst: string): Judgement;
  ```

- [ ] **Step 1: 실패 테스트** — `judge.test.ts`

  | 케이스 | 기대 |
  |---|---|
  | 정상 8종 순서대로, 기한 내 | `passed`, `failures=[]`, `warnings=[]`, `reorder=null` |
  | 필수(이용증명원) 없음 | `failed`, `failures`에 `"필수 서류 없음: 이용증명원"` |
  | 조건부(신분증) 없음 | `passed`, `warnings`에 `"신분증 없음(대체·생략 가능 — 확인 필요)"` |
  | 이용증명원 2026-11-09, today 2026-12-10 | `failed`, `"이용증명원 발급기한 초과(2026-11-09 발급, 1개월)"` |
  | 이용증명원 2026-11-10, today 2026-12-10 | 통과(당일까지 유효) |
  | 이용증명원 2026-01-31, today 2026-02-28 | 통과. today 2026-03-01이면 실패 |
  | 재직증명서 `issueDate=null` | `failed`, `"재직증명서 발급일을 읽지 못했습니다"` |
  | 위탁계약서 날인 둘 쪽 0장 | `failed`, `"위탁계약서: 학교·진학 날인이 함께 있는 쪽이 없습니다"` |
  | 위탁계약서 3쪽 중 1쪽만 `bothSeals` | `passed`. `reorder`가 그 1쪽만 맨 끝에 두고 나머지 위탁계약서 쪽은 뺀다. `warnings`에 `"위탁계약서 n쪽 중 날인 쪽 1장만 남깁니다"` |
  | 순서 뒤섞임(신청서가 1쪽) | `passed`, `reorder`가 기준 순서 |
  | `기타` 1쪽 | `passed`, `warnings`에 `"알 수 없는 쪽: 4쪽"`, `reorder`에서 재직증명서 뒤·위탁계약서 앞 |
  | 같은 서류 여러 쪽(신청서 2쪽) | 연속으로 유지, 원래 상대 순서 보존 |

- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/sms-sender/submit`
  - 기대: FAIL (모듈 없음)
- [ ] **Step 3: 구현**
  - 기한: `issueDate`에 N개월을 더한다(월말 클램프). 오늘이 그 날짜 **이하**면 유효다.
  - 재정렬은 안정 정렬이다. 기준 순위는 `SUBMIT_DOC_ORDER` 순서이고, 선택·기타는 재직증명서와 위탁계약서 사이다.
- [ ] **Step 4: 실행**
  - 명령: 같은 명령
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 학교 제출서류 판정 기준·판정 함수`

### Task 2: DB `sms_doc_submissions` + 행 스키마 — 병렬 가능

**Files:**
- Create:
  - `supabase/migrations/20261210b_sms_doc_submissions.sql`
  - `src/features/sms-sender/submit/schemas.ts`
- Test: `src/features/sms-sender/submit/__tests__/migration.test.ts`, `schemas.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const SUBMISSION_STATUS = ["unverified","queued","verifying","passed","failed","sent"] as const;
  export type SubmissionStatus = (typeof SUBMISSION_STATUS)[number];
  export const verifyResultSchema; // z.object({ pages: PageRead[], judgement: Judgement, readAt: string })
  export type SubmissionRow = {
    drive_item_id: string; school: string; file_name: string; status: SubmissionStatus;
    verified_etag: string | null; verify_result: VerifyResult | null; claimed_at: string | null;
    verified_at: string | null; sent_at: string | null; sent_by: string | null;
    sent_message_id: string | null; sent_to: string[] | null; error: string | null; updated_at: string;
  };
  ```
- 마이그레이션:
  - 표 생성. `drive_item_id text primary key`. `status` CHECK는 위 6값.
  - RLS enable. authenticated는 select만 하고(insert·update·delete grant 없음), service_role은 all.
  - `begin; … commit;`과 `notify pgrst, 'reload schema'`를 넣는다.

- [ ] **Step 1: 실패 테스트**
  - 마이그레이션 원문(주석 제거 후):
    - `create table if not exists public.sms_doc_submissions`
    - status CHECK 6값
    - `grant select on public.sms_doc_submissions to authenticated`
    - authenticated에 대한 `grant (insert|update|delete)`가 **없음**
    - `enable row level security`
  - 스키마: `verifyResultSchema`가 정상 객체를 통과시키고, `kind`가 모르는 값이면 거부한다.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/sms-sender/submit`
  - 기대: FAIL
- [ ] **Step 3: 구현** (`PageRead`·`Judgement` 타입은 Task 1 것을 import한다. 병렬로 진행하면 `judge.ts` 타입만 먼저 맞춰 둔다)
- [ ] **Step 4: 실행**
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 학교 제출서류 발송 상태 표`

### Task 3: Graph 파일 헬퍼 + 큰 첨부 메일 — 병렬 가능

**Files:**
- Create:
  - `src/lib/microsoft/drive-items.ts`
  - `src/lib/microsoft/sendmail-large.ts`
- Test: `src/lib/microsoft/__tests__/drive-items.test.ts`, `sendmail-large.test.ts` (fetch mock, 기존 `__tests__` 방식)

**Interfaces:**
- Produces:
  ```ts
  // drive-items.ts — 모두 token 선택 인자, 실패는 throw 대신 { ok:false, error }
  export type DriveItemMeta = { id: string; name: string; eTag: string; size: number; webUrl: string; parentPath: string };
  export async function getItemMeta(driveId: string, itemId: string): Promise<{ ok: true; item: DriveItemMeta } | { ok: false; error: string }>;
  export async function getDownloadUrl(driveId: string, itemId: string): Promise<{ ok: true; url: string; eTag: string } | { ok: false; error: string }>; // @microsoft.graph.downloadUrl
  export async function downloadItem(driveId: string, itemId: string): Promise<{ ok: true; bytes: Buffer; eTag: string } | { ok: false; error: string }>;
  export async function moveItem(driveId: string, itemId: string, destFolderPath: string, opts?: { newName?: string }): Promise<{ ok: true } | { ok: false; error: string }>; // PATCH parentReference.path = /drive/root:/<path>, ensureFolder 로 대상 폴더 보장
  export async function copyItem(driveId: string, itemId: string, destFolderPath: string, newName: string): Promise<{ ok: true } | { ok: false; error: string }>; // POST /copy (202 monitor 는 기다리지 않음 — 대신 성공 판정은 202)
  export async function replaceContent(driveId: string, itemId: string, bytes: Buffer, ifMatch: string): Promise<{ ok: true; eTag: string } | { ok: false; error: string; conflict?: boolean }>; // 4MB 이하 PUT /content, 초과는 createUploadSession(item) — 둘 다 If-Match, 412 → conflict:true
  export async function findChildByName(driveId: string, folderPath: string, name: string): Promise<{ ok: true; id: string | null } | { ok: false; error: string }>;
  // sendmail-large.ts
  export async function sendGraphMailWithLargeAttachment(args: {
    senderUserId: string; to: { email: string; name?: string }[]; cc?: { email: string; name?: string }[];
    subject: string; html: string; attachment: { name: string; contentType: string; bytes: Buffer };
  }): Promise<{ ok: true; messageId: string } | { ok: false; error: string }>;
  // 3MB 이하: POST /users/{sender}/messages (첨부 base64 포함) → POST /messages/{id}/send
  // 3MB 초과: 초안 생성 → /messages/{id}/attachments/createUploadSession → 조각 PUT → send
  ```

- [ ] **Step 1: 실패 테스트**
  - `moveItem`이 `PATCH /drives/{d}/items/{id}` body `{ parentReference: { path: "/drive/root:/<경로>" } }`를 보낸다.
  - `replaceContent`
    - 412이면 `{ ok:false, conflict:true }`
    - 3MB 데이터는 PUT 한 번
    - 5MB는 업로드 세션 + 조각 PUT 두 번
    - 둘 다 `If-Match` 헤더를 단다.
  - `sendGraphMailWithLargeAttachment`
    - 1MB: 초안 body에 `attachments[0].contentBytes`가 있고 send 호출.
    - 5MB: 초안 body에 attachments가 없고, `attachments/createUploadSession`이 `attachmentItem: { attachmentType:"file", name, size }`를 받고, send를 호출한다.
    - to 2명·cc 1명이 `toRecipients`/`ccRecipients`에 그대로 실린다.
    - 실패 응답이면 `{ok:false}`이고 던지지 않는다.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/lib/microsoft/__tests__/drive-items.test.ts src/lib/microsoft/__tests__/sendmail-large.test.ts`
  - 기대: FAIL
- [ ] **Step 3: 구현** (`getGraphToken`·`ensureFolder` 재사용. 조각 크기는 320KiB 배수, `drive-upload.ts`와 같다)
- [ ] **Step 4: 실행**
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: Graph 파일 이동·덮어쓰기와 큰 첨부 메일 헬퍼`

### Task 4: PDF 재정렬 (`pdf-lib`) — 병렬 가능

**Files:**
- Modify: `package.json`(`pdf-lib` 의존성 추가 — `npm install pdf-lib`)
- Create: `src/features/sms-sender/submit/reorder.ts`
- Test: `src/features/sms-sender/submit/__tests__/reorder.test.ts`

**Interfaces:**
- Produces: `export async function reorderPdf(bytes: Uint8Array, order: number[]): Promise<Uint8Array>` — `order`는 1-based 원래 쪽 번호. 빠진 쪽은 결과에서 제외한다(위탁계약서 여분).

- [ ] **Step 1: 실패 테스트**
  - pdf-lib로 쪽마다 크기가 다른 4쪽 PDF를 만든다(쪽 식별용, 예: 너비 100·200·300·400).
  - `reorderPdf(b, [3,1,2])` 결과는 3쪽이고 너비 순서가 `[300,100,200]`이다.
  - `order`에 범위 밖 번호가 있으면 throw한다.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/sms-sender/submit/__tests__/reorder.test.ts`
  - 기대: FAIL
- [ ] **Step 3: 구현** (`PDFDocument.load` → `create` → `copyPages(src, order.map(n=>n-1))`)
- [ ] **Step 4: 실행**
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 학교 제출서류 PDF 쪽 재정렬`

### Task 5: 판독 큐 API (claim·report) + 프롬프트

**Files:**
- Create:
  - `src/features/sms-sender/submit/verify-prompt.ts`
  - `src/features/sms-sender/submit/verify-flow.ts`(server-only, report 처리)
  - `src/app/api/sms-doc-verify/route.ts`
- Test:
  - `src/features/sms-sender/submit/__tests__/verify-prompt.test.ts`
  - `src/features/sms-sender/submit/__tests__/verify-flow.test.ts`
  - `src/app/api/sms-doc-verify/__tests__/route.test.ts`

**Interfaces:**
- Consumes:
  - `judgeSubmission`, `SUBMIT_DOC_ORDER`, `OPTIONAL_DOCS` (Task 1)
  - `verifyResultSchema` (Task 2)
  - `getDownloadUrl`, `downloadItem`, `copyItem`, `replaceContent`, `moveItem` (Task 3)
  - `reorderPdf` (Task 4)
- Produces:
  - `buildVerifyPrompt(): string` — 쪽마다 JSON 한 줄 `{"page":n,"kind":"…","issueDate":"YYYY-MM-DD"|null,"bothSeals":true|false}`를 요구한다. kind 목록은 rules에서 만든다.
  - `parsePageReads(raw: string): PageRead[] | null` — 코드펜스·앞뒤 잡문을 허용한다.
  - `GET /api/sms-doc-verify` (Bearer CRON_SECRET):
    - `queued`, 또는 `verifying`이면서 `claimed_at`이 10분을 넘긴 1건을 `verifying` + `claimed_at=now`로 바꾼다(조건부 update로 중복 claim 방지).
    - 응답: `{ ok:true, job:{ id, fileName, downloadUrl, eTag, prompt } }` 또는 `{ ok:true, job:null }`
  - `POST /api/sms-doc-verify` body `{ id, eTag, raw } | { id, error }` → `processVerifyReport`
    - `parsePageReads` 실패 → `failed`, error `"판독 결과를 읽지 못했습니다"`
    - `judgeSubmission(pages, todayKst)`
    - `failed` → `failed` + `verify_result` 저장
    - `passed` + `reorder`
      1. `copyItem` → `99. 이전 자료/제출서류 원본`, 이름 `{YYYYMMDD}_{원래 이름}`
      2. `downloadItem`
      3. `reorderPdf`
      4. `replaceContent(If-Match=보고된 eTag)` — conflict이면 `failed`, error `"판독 중 파일이 바뀌었습니다 — 다시 검증하세요"`
    - `passed` → `status='passed'`, `verified_etag`(재정렬했으면 새 eTag), `verified_at` 저장. 파일이 `완료/검토완료` 밖이면 `moveItem`(실패해도 passed 유지, error에 이동 실패 기록)
  - `export const maxDuration = 60`

- [ ] **Step 1: 실패 테스트** (Graph·Supabase mock — `src/app/api/postal/extract/__tests__/route.test.ts` 방식)
  - 401: 비밀키 없음 또는 틀림
  - 큐 비면 `job:null`
  - 10분 지난 `verifying`을 다시 claim
  - 프롬프트에 8종 이름과 `기타`가 들어간다
  - `parsePageReads`: 코드펜스 포함 원문 OK, 깨진 JSON이면 null
  - report
    - 실패 판정 → `failed` 저장
    - 통과·재정렬 없음 → `passed` + 이동
    - 통과·재정렬 → copy → replace(If-Match 보고 eTag) → passed(새 eTag)
    - replace 412 → `failed` 문구
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/sms-sender/submit src/app/api/sms-doc-verify`
  - 기대: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행**
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 학교 제출서류 판독 큐 API·재정렬`

### Task 6: 회사 PC 폴러 스크립트 (Task 5의 API 계약에만 의존)

**Files:**
- Create:
  - `scripts/sms-doc-verify/verify-local.mjs`(우편물 `scripts/postal/extract-local.mjs` 구조 복제)
  - `scripts/sms-doc-verify/register-verify-task.ps1`
  - `scripts/sms-doc-verify/README.md`
- Test: 없음(스크립트). 대신 `node --check scripts/sms-doc-verify/verify-local.mjs`로 문법을 확인한다.

**동작:**
1. 3초마다 GET claim한다.
2. job이 있으면 downloadUrl로 PDF를 임시 폴더에 받는다.
3. Agent SDK `query`로 `Read`만 허용해 판독한다. 우편물과 같은 격리 옵션(`strictMcpConfig`·`mcpServers:{}`·`settingSources:[]`·`disallowedTools`)을 쓰고, 타임아웃은 10분이다.
4. 최종 텍스트를 `{id,eTag,raw}`로 POST하고, 오류는 `{id,error}`로 POST한다.
5. 임시 파일을 지운다.
6. heartbeat는 `scripts/lib/heartbeat.mjs`, fetch는 `fetchWithTimeout`을 쓴다.

- [ ] **Step 1: 스크립트 작성**
- [ ] **Step 2: `node --check`**
  - 기대: 출력 없음
- [ ] **Step 3: 커밋** `feat: 학교 제출서류 판독 회사 PC 폴러`

### Task 7: 목록 로더 + server actions (검증 요청·발송)

**Files:**
- Create:
  - `src/features/sms-sender/submit/queries.ts`(server-only)
  - `src/features/sms-sender/submit/actions.ts`(`"use server"`)
  - `src/features/sms-sender/submit/mail.ts`(제목·본문 기본값, 받는 사람 정리)
  - `src/features/sms-sender/submit/destination.ts`(제출완료 하위 폴더 판정, 순수)
- Test: `__tests__/queries.test.ts`, `actions.test.ts`, `mail.test.ts`, `destination.test.ts`

**Interfaces:**
- Consumes: Task 2 행, Task 3 헬퍼, `fetchDocFiles`·`canonicalSchoolName`·`getSmsSenderData`(기존)
- Produces:
  ```ts
  // destination.ts
  export function submittedFolderFor(school: { apply: boolean; pims: boolean } | null): "접수" | "PIMS" | "접수+PIMS" | null;
  // mail.ts
  export const FIXED_TO: readonly { email: string; name: string }[]; // 윤세민·이승범
  export const FIXED_CC: readonly { email: string; name: string }[]; // 송영신
  export function defaultSubject(school: string): string; // "[진학어플라이] {school} SMS 발신번호 사전등록 서류 제출"
  export function defaultBody(school: string, senderName: string): string;
  export function mergeRecipients(extra: string[]): { ok: true; to: { email: string; name?: string }[] } | { ok: false; error: string }; // 고정 2명 + 추가(zod email, 중복 제거, 고정 제거 불가)
  // queries.ts
  export type SubmitListRow = { itemId: string; fileName: string; school: string; folder: string; webUrl: string; status: SubmissionStatus; result: VerifyResult | null; verifiedAt: string | null; sentAt: string | null; error: string | null };
  export async function listSubmitRows(): Promise<{ ok: true; rows: SubmitListRow[] } | { ok: false; message: string }>;
  // fetchDocFiles 중 .pdf, folder 가 "완료/제출완료" 로 시작하지 않는 것 + DB 행 병합(없으면 unverified). 학교명 = 파일명 "(…)" → canonicalSchoolName
  // actions.ts
  export async function requestVerify(itemId: string): Promise<{ ok: true } | { ok: false; error: string }>; // upsert queued (queued/verifying 이면 그대로 ok)
  export async function sendSubmission(input: { itemId: string; extraTo: string[]; subject: string; body: string; warningsAcknowledged: boolean }): Promise<{ ok: true; moved: boolean; dryRun: boolean } | { ok: false; error: string }>;
  ```
- `sendSubmission` 순서:
  1. 권한(`canViewMenu`)과 zod 검증
  2. 행이 `passed`가 아니면 `"검증을 통과한 파일만 보낼 수 있습니다"`
  3. 경고가 있는데 `!warningsAcknowledged`이면 `"경고를 확인해 주세요"`
  4. `getItemMeta`의 eTag ≠ `verified_etag`이면 `"검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요"`
  5. dry-run이면 기록만 하고 `{dryRun:true}`
  6. `downloadItem` → `sendGraphMailWithLargeAttachment(sender=me.email, to=merge, cc=FIXED_CC)`
  7. `sent` 기록(sent_by, sent_to, message id)
  8. 대상 폴더 = `submittedFolderFor(_학교 행)`
     - null이면 이동하지 않고 `moved:false`, error `"제출완료 폴더를 정하지 못했습니다(현황표 학교 정보 확인)"`
     - 같은 이름이 있으면 그 파일을 `99. 이전 자료/제출서류 원본`으로 먼저 `moveItem`(이름 앞에 날짜를 붙인다)
     - 그다음 `moveItem`
  9. `logActivity`(domain `internal-admin`)
  10. `revalidatePath('/dashboard/internal-admin')`

- [ ] **Step 1: 실패 테스트**
  - `destination` 4경우: 접수만 / PIMS만 / 둘 다 / null·둘 다 false
  - `mergeRecipients`: 고정 2명 유지, 추가 중복과 대소문자 제거, 잘못된 주소는 오류
  - `listSubmitRows`: 제출완료 폴더 제외, PDF 아닌 파일 제외, DB 상태 병합
  - `sendSubmission`
    - Review Focus 1·5
    - 경고 미확인 → 막음
    - dry-run → 발송·이동 호출 0회
    - 정상 → 메일 cc에 송영신만, to에 고정 2 + 추가
    - 같은 이름 충돌 → 기존 파일 먼저 이동
  - `requestVerify`: 권한 없음 → 거부. `verifying` → 그대로 ok
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/features/sms-sender/submit`
  - 기대: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 실행**
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 학교 제출서류 목록·검증 요청·발송 action`

### Task 8: 화면 — 서브 탭 + 목록 + 인스펙터(결과표·발송 폼) + 문서

**Files:**
- Modify:
  - `src/app/dashboard/internal-admin/tabs.ts`(`SUB_VIEWS`에 `{ key:"submit", label:"학교 제출서류 발송", href:\`${BASE}?tab=sms&view=submit\` }`를 맨 끝에)
  - `src/app/dashboard/internal-admin/page.tsx`(`renderView`의 submit 분기 — `listSubmitRows`. 로더 실패 시 `SourceError`)
  - `CLAUDE.md`(내부관리자 문단 — 흐름, 폴러 등록, 마이그레이션 순서)
- Create:
  - `src/app/dashboard/internal-admin/_components/SubmitTab.tsx`(`SmsListShell` 골격, 열: 학교·위치·검증·최종 검증·동작)
  - `src/app/dashboard/internal-admin/_components/SubmitInspector.tsx`(쪽 순서표, 실패·경고, `passed`면 발송 폼: 고정 받는 사람 칩(삭제 불가) + 추가 입력, 참조 송영신 표시, 제목·본문, 경고 확인 체크박스, [발송])
- Test:
  - `src/app/dashboard/internal-admin/__tests__/tabs.test.ts`(기존 파일에 추가)
  - `SubmitTab.test.tsx`, `SubmitInspector.test.tsx`

- [ ] **Step 1: 실패 테스트**
  - 탭: `SUB_VIEWS` 마지막이 `submit`/`학교 제출서류 발송`. `resolveView("sms","submit") === "submit"`
  - SubmitTab
    - `unverified`·`failed` 행에 [서류 검증] 버튼 → `requestVerify(itemId)`
    - `queued`·`verifying`은 버튼 대신 `검증 중…`
  - SubmitInspector
    - `failed`면 실패 사유가 나오고 발송 폼이 없다.
    - `passed`면 받는 사람 칩 두 개(윤세민·이승범)와 `참조 송영신`이 보인다.
    - 경고가 있으면 체크 전까지 [발송]이 disabled다.
    - [발송]을 누르면 `sendSubmission`이 `{itemId, extraTo, subject, body, warningsAcknowledged:true}`로 호출된다.
    - 성공 문구, dry-run 문구를 보여 준다.
- [ ] **Step 2: 실행**
  - 명령: `npx vitest run src/app/dashboard/internal-admin`
  - 기대: FAIL
- [ ] **Step 3: 구현** (버튼 호버 `hover:bg-ink hover:text-cream`, 하드코딩 색 금지, 날짜는 `kstFormat`)
- [ ] **Step 4: 실행**
  - 명령: `npx vitest run src/app/dashboard/internal-admin src/features/sms-sender` + `npm run lint` + `npx tsc --noEmit`
  - 기대: PASS
- [ ] **Step 5: 커밋** `feat: 내부관리자 학교 제출서류 발송 탭`

## 실행 메모

- Task 1–4는 서로 독립이다. worktree 작업자로 병렬 실행한다(메모리: 독립 단계는 알아서 병렬).
- Task 5·7은 1–4에 의존한다. Task 6은 5의 계약만 보고 병렬로 할 수 있다. Task 8은 7에 의존한다.
- 끝나면 새 리뷰어가 브랜치 전체를 검토한다.
- 마이그레이션 적용과 폴러 등록은 사용자 확인 뒤에 한다.
