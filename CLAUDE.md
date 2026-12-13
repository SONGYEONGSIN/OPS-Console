# OPS-Console

에디토리얼 톤 사내 운영 관리 시스템.

## Tech Stack

- **Framework**: Next.js (App Router) + TypeScript
- **Styling**: Tailwind CSS 4
- **Database / Auth**: Supabase (@supabase/ssr)
- **Validation**: zod
- **Testing**: Vitest (unit) + Playwright (E2E)
- **Linting**: ESLint + Prettier

## Project Structure

```
OPS-Console/
├── .claude/             # rules/agents/hooks/skills/memory/metrics/messages
├── src/
│   ├── app/
│   │   ├── login/                       # 인증 (signin/signup/SSO/reset)
│   │   ├── auth/                        # OAuth callback + onboarding callback
│   │   ├── api/worklog/log/             # 클라이언트 활동 로그 ingest (POST)
│   │   ├── global-error.tsx             # 한글 에러 페이지
│   │   └── dashboard/                   # OPS Console
│   │       ├── _components/             # chrome / sidebar / patterns / inspector / page-header
│   │       │   ├── PageActivityLogger.tsx  # 페이지 enter/leave 자동 worklog 적재
│   │       │   └── inspector/list-variants/  # 32 variant registry (open/closed)
│   │       ├── _data/                   # sidebar / page-meta-config / page-meta-derive
│   │       ├── services / contracts / contacts / incidents / backup / receivables  # 운영 list
│   │       ├── handover / onboarding / my-todo / my-ai-work / ai-tips             # 작업 list
│   │       ├── schedule / notices / feedback / team / worklog / ai-insight         # 일반 list
│   │       └── settings/                # admin only — env/build/deploy/db snapshot
│   ├── components/                      # auth/AuthChrome, common/(ScopeChips·ListPagination·ListSearch·ListSelect)
│   ├── features/                        # 도메인별 schemas/queries/actions (+ __tests__)
│   │   # auth · operators · services · contracts · contacts · incidents · backup-requests
│   │   # handover (records/progress/mail/categories) · onboarding (cohorts/checklist)
│   │   # ai-work · ai-tips · todos · worklog · schedule · posts · todos · menu-counts
│   ├── lib/
│   │   ├── pdf/                         # incident · incident-report · meeting · quote · report (Pretendard Bold + fixed h/f)
│   │   ├── microsoft/                   # Graph sendMail · workbook-session · auth
│   │   └── supabase/                    # server / browser / admin
│   └── proxy.ts                         # 미인증 가드 + /login 리다이렉트 (Next 16)
├── e2e/                                 # Playwright spec
├── supabase/migrations/                 # 30+ 마이그 (operators / 도메인별 + RLS + GRANT)
├── public/fonts/                        # Pretendard-Regular.ttf + Pretendard-Bold.otf
├── scripts/                             # 운영/검증/import 도구 + mail-test
├── CLAUDE.md
└── package.json
```

## Design System

- **Design Tokens**: `src/lib/design-tokens.ts` — 색상, 간격, 타이포 중앙 정의
- **Common Components**: `src/components/common/` — 재사용 UI 패턴 (3회+ 반복 추출)
- **색상 규칙**: 컴포넌트에서 하드코딩 hex/rgb/hsl 금지, Tailwind 클래스 또는 토큰 사용
- **인터랙션 표준** (#846·#848): 목록/메뉴 항목형(테이블 행·nav·드롭다운·자동완성)은 호버 `hover:bg-line-soft`, 선택 `border-vermilion bg-vermilion/10 text-vermilion` — 운영가이드 좌측 nav가 기준. 버튼/토글/페이지네이션 호버는 별도 (이 표준 적용 금지)
- **표면·입력창 표준** (화이트 리뉴얼): 콘텐츠·크롬 배경 `bg-paper`(#ffffff, 사이드바만 웜 화이트 유지) / 카드·빈 상태 영역 `bg-situation-bg`(#fdfdfb, 운영리포트 카드 기준) / 기본 입력창(input/select/textarea) `border-line-soft bg-field-bg`(#fdfdfb) + `focus:border-ink focus:bg-white` / 검색창 `border-line-soft bg-search-field-bg`(잉크 4% 틴트) + 포커스 동일. 색 조정은 globals.css 토큰 한 줄로
- **날짜·시각**: `@/lib/kst-format` 의 `kstFormat(options)` — KST + 24시간제가 딸려 온다. `Intl.DateTimeFormat("ko-KR", …)` 직접 호출 금지(12시간제로 샌다)
- **버튼 호버**: `hover:bg-ink hover:text-cream` (보더 있으면 `hover:border-ink` 함께). 약한 톤(`hover:bg-washi`)은 버튼에 금지 — 카드·행은 별개
- **헤더 액션 버튼**: 목록 제목 오른쪽 액션은 `components/common/HeaderActionButton` — vermilion 배경 하나뿐이고 변형 없음. 클래스만 필요하면 `HEADER_ACTION_CLASS`
- **숫자 표기**: 금액·건수·순번은 **기본 폰트 + `tabular-nums`**(KpiCard가 기준). `font-mono`는 식별자·기계값 전용 — 등기번호·경로·호출 명령어·해시
- **검증**: `hooks/design-lint.sh`가 Write/Edit 시 자동 감지, `/design-audit`로 전체 스캔

## list-variants 아키텍처 (open/closed)

- **위치**: `src/app/dashboard/_components/inspector/list-variants/`
- **레지스트리**: `registry.ts`가 import-time static binding으로 **32 variant** → 컴포넌트 매핑 (전체 목록은 `list-variants/types.ts` Variant union 참조). RSC 직렬화 호환 — inline factory 금지
- **슬롯**: 각 variant 폴더에 `View.tsx` / `EditForm.tsx` / `Table.tsx` / `filters.ts` (filter 옵션 + blank 행 factory). 모두 optional
- **신규 도메인 추가 비용**: 1 폴더 신설 + `registry.ts` 1줄 + `types.ts` Variant union 1줄. dispatcher 무변경
- **Variant union 단일 정의**: `list-variants/types.ts`에 한 곳만. InspectorListBody / ListPattern이 import type으로 재사용
- **공통 상수**: `status.ts` — STATUS_LABEL / STATUS_COLOR / STATUS_RING. variant별 override 가능
- **dispatcher 예외**: `post-feedback`/`post-notice` variant prop 분기, `my-todo` Table은 `onToggleDone` closure, `handover`는 chip 비활성 (`Filters: []`)

## Commands

```bash
npm run dev                          # 개발 서버 (포트 3000)
npm run build                        # 프로덕션 빌드
npm run lint                         # ESLint
npm run typecheck                    # tsc --noEmit
npm test                             # Vitest unit (TZ=Asia/Seoul)
npm run test:e2e                     # Playwright E2E (기본 webServer 3010)
npm run test:e2e -- --workers=1      # parallel race 회피 (dashboard 인증 테스트)
```

E2E 운영 메모:
- 로컬에서 `npm run dev` 띄운 상태로 e2e 실행 시 `E2E_BASE_URL=http://localhost:3000` 설정 + `--workers=1`
- `TEST_USER_EMAIL`/`TEST_USER_PASSWORD`가 Supabase 실 사용자와 동기되어야 인증 의존 테스트(~30건) 동작
- viewer 권한 테스트 시 `allowed_menus`도 함께 설정 필요 (예: `ALLOWED_MENUS=receivables PERMISSION=member node scripts/toggle-permission.mjs`)

빌드 운영 메모:
- `NODE_ENV=development` shell leak 시 `next build`가 dev React로 prerender → `/_global-error` useContext 에러 발생. `unset NODE_ENV` 또는 `NODE_ENV=production` 강제. CI는 unset 정상 동작
- `next-env.d.ts`는 gitignore (dev/build마다 routes.d.ts 참조가 바뀌는 생성 파일). fresh clone에서 typecheck 전에 `npx next typegen` 필요 (CI 반영됨)

## 운영 메일·첨부 (Microsoft Graph sendMail)

- **브랜드 통일**: 메일 제목/본문/첨부 헤더 모두 `[운영부 상황실]` (OPS-Console 노출 X)
- **발신자**: 로그인한 운영자 본인 메일박스 (Azure AD UPN = operators.email). Azure AD App에 `Mail.Send` Application permission + admin consent 필요
- **안전장치**: `MAIL_DRY_RUN=true` 시 실제 발송 안 함, 이력 테이블에 `status='dry_run'`만 적재
- **첨부 형식**: 인수인계·백업요청은 **HTML 첨부**(`.html`, `text/html`) — 메일 클라이언트에서 바로 열린다. PDF는 사고/경위서·회의록·견적·리포트에서 사용
- **PDF 시인성** (`src/lib/pdf/*-pdf.tsx`): Pretendard Regular + Bold 다중 weight, 모든 페이지 fixed header(서비스명·브랜드) + footer(자동발송·페이지 번호), 카테고리 배지(흰 글씨 + vermilion 배경), `minPresenceAhead`로 헤더 외로움 방지, 배경색 제거(메일 클라이언트 테마)

도메인별 동작:
- **미수채권 독려** (receivables): admin 수동 트리거 → 경과일수 ≥ `MAIL_REMINDER_THRESHOLD_DAYS`(기본 10일) 청구건을 `학교담당자` 컬럼 이메일로 그룹화 일괄 발송. 이력 `receivables_mail_sends`
- **인수인계 요청** (handover): wizard step3에서 발송. 14 카테고리 → **HTML 첨부**(`features/handover/html-document.ts`). 이력 `handover_progress`
- **사고보고** (incidents): 등록 시 담당부서 고정 보고자(운영1팀 허승철 / 운영2팀 송영신)에게 PDF 첨부 발송. **운영2팀 건은 허승철 부장도 참조로 받는다**(2026-12-10, `cc.ts` 의 `withDepartmentCc` — 운영1팀은 받는 사람이라 참조에 또 넣지 않는다). **대학이 4년제면 그 대학 영업자를, 그중 사고 등급이 높음 이상(심각·높음)이면 이사님(조직권한 role `이사`)도 참조**로 넣는다(4년제 2026-11-24, 이사님 등급 기준 2026-12-10 — 등급이 없는 기존 사고는 기준 미달) — 대분류·영업자는 총괄장 `02. 배정리스트`의 `대분류`·`영업자` 칸이 정본이고, 영업자 칸은 이름뿐이라 조직권한 **영업팀**에서 같은 이름으로 메일을 찾는다(`features/incidents/cc.ts`). 이사님(이이화)은 `mail_cc_excluded` 가 켜져 있지만 **이 메일만 예외**(사용자 지시). 영업자를 못 찾거나 시트를 못 읽으면 참조 없이 보내고 활동 로그에 사정을 적는다. **영업팀은 운영 업무를 안 맡는다** — 부서 `영업부`(앱이 팀으로 채움, 운영부 뉴스레터 제외), 운영자 고르는 칸(`pickableOperators`)·경위서 결재선에서 빠지고, **영업자는 사고보고 메일만 받는다** — 이름으로 운영자 메일을 찾는 자동 발송(매뉴얼 점검 알림 `loadOperatorDirectory`, 경쟁률 점검 Teams `operatorEmails`)도 영업팀을 뺀다. 나머지 운영자 발송은 원래 운영팀·작성 명단·고정 목록에서 받는 사람을 골라 영업팀에 닿지 않는다. 이력 `incident_mail_sends`(참조는 활동 로그 `mail_cc`). 사고 등급(심각/높음/보통/낮음)은 신규 보고만 필수이고 기존 행은 NULL 이며, 기준 문구는 `incident_severity_criteria`(admin 이 폼의 `?` 옆 톱니로 고친다)이고 경위서·PDF·메일에는 넣지 않는다. **경위서 결재라인은 담당자·팀장·부장·본부장 4칸**(인스펙터·편집 화면·공문 PDF 같은 고정 라벨 `APPROVAL_LABELS`)이고 저장 칼럼은 이름과 뜻이 다르다 — `approver_*`=팀장(승인자), **`director_*`=부장, `ceo_*`=본부장**. 기준 인물은 **사고 담당자**(생성·화면·PDF·발송 모두, 없거나 운영자 목록에 없으면 작성자)이고, 팀장은 leader → 같은 팀 팀장 → 같은 팀 부장(운영1팀 허승철 겸임), 부장은 같은 팀 → 전사, 본부장은 영업팀 밖 role `이사`(이사님 참조 `cc.ts` 와 같은 사람)다. **승인은 팀장 → 부장 2단계다**(2026-12-10) — 팀장이 승인하면 `pending_director`(부장승인대기)로 넘어가고 부장(`director_email`)이 승인해야 승인완료다. 팀장이 부장을 겸하거나(운영1팀 허승철) 부장 메일이 없으면 한 번으로 승인한다. 누가 지금 승인·반려하는지는 `approval-flow.ts` 의 `currentApproverEmail` 하나가 답한다(액션·결재 큐·인스펙터 버튼 공용). 어느 단계에서 반려하든 작성자에게 돌아가고 다시 요청하면 팀장부터다. 사고 공유 필드 동결은 최종 승인 때만 한다. 팀장 승인 시각은 `team_approved_at` 에 남는다(다시 요청·승인 취소 때 비움). **결재라인 칸은 저장값이 먼저다** — 대학 발송 때도 지금 조직으로 덮지 않고 빈 칸만 채운다(승인한 사람과 공문 이름이 갈리지 않게). **결재 알림 메일 넷**(승인 요청→팀장, 팀장 승인→부장, 반려·최종 승인→작성자)을 동작한 사람 메일함에서 보낸다(`approval-notify.ts`, 참조·첨부 없음, `MAIL_DRY_RUN` 존중, 실패해도 전이는 유지하고 활동 로그에 남는다). 마이그레이션 `20261210_incident_reports_director_approval` 은 **앱보다 먼저** 적용한다(설계 `docs/superpowers/specs/2026-12-10-incident-report-director-approval-design.md`). 승인자가 비면 아무도 승인 못 하므로 `submitForApproval` 이 같은 기준으로 다시 계산해 저장하고, 그래도 없으면 제출을 막는다(운영자 조회 실패는 '불러오지 못했습니다' 로 따로 안내, `pickApprovalChain`·`chainFromOperators`, 설계 `docs/superpowers/specs/2026-11-26-incident-report-approval-chain-design.md`). **경위서 결재·발송 칸(상태·결재선·시행번호·수신자 등)은 DB 에서 서버(service_role)만 쓴다** — authenticated 는 본문 11칸만 칼럼 grant 로 고치고(목록 = `incidentReportUpdateSchema` 키 + `updated_at`, `write-lock-migration.test.ts` 가 원문 대조), 행은 작성 중·반려 + 작성자/admin 만이며 insert·delete 는 없다. 새 칼럼은 grant 에 안 적으면 기본으로 막힌다. 상태 전이·생성은 action 이 검사한 뒤 admin client 로 쓰고(`.in("status", from)`), 본문 저장(`updateIncidentReport`)만 사용자 client 다. 사고 담당자(`assignee_*`)는 트리거로 잠근다(바꾸면 삭제 정책을 통과해 남의 사고·경위서를 지울 수 있었다). **승인·발송된 경위서가 있는 사고는 admin 만 삭제한다** — `deleteIncident` 가 먼저 확인해 이유를 알려 주는 것이 정본이고 삭제 정책(`20261126c`)이 두 번째 겹이다(경위서·발송 이력이 cascade 로 함께 지워지기 때문). 경위서 생성은 사고 등록과 같은 기준(활성 + admin·member, `canCreateReport`)이고 본문 편집 판정은 화면·action 이 `canEditReport` 하나를 쓴다. **잠금 마이그레이션(`20261126_incident_reports_write_lock`·`20261126b_incidents_assignee_guard`·`20261126c_incidents_delete_reported_admin_only`)은 앱 배포 뒤 적용한다** — 먼저 적용하면 옛 앱의 생성·제출·승인이 42501 로 깨진다(설계 `docs/superpowers/specs/2026-11-26-incident-write-permissions-design.md`).
- **백업 요청** (backup-requests): 그룹별 발송 — 1명 일괄 모드 (single group) / 서비스별 모드 (per-substitute group). **HTML 첨부도 그룹별 본인 담당 services만 렌더** (메일 본문↔첨부 일관). 이력 `backup_request_mail_sends`

테스트 발송 스크립트 (DB 영향 없음, 단일 Graph 호출):
- `scripts/handover-mail-test.mjs` — `TARGET_EMAIL=` 환경 변수
- `scripts/backup-request-mail-test.mjs` — `MODE=bulk|per-service` + `TARGET_EMAIL` + `TARGET_EMAIL_2`

## 개발·테스트 오픈안내 탭 (대학 오픈 안내 메일 자동 발송)

`/dashboard/dev-test?tab=open-notice` — 원서접수 페이지가 열렸다고 대학 담당자에게 알린다. **담당 운영자가 서비스별로 토글을 켜두면 오픈 시각에 알아서 나간다.**

**발송 시각을 사람이 입력하지 않는다.** 오픈 시각은 `closing_services.write_start_at` 에 이미 있어서, 다시 입력하게 하면 같은 값을 두 벌로 만드는 것이고 둘이 어긋나면 엉뚱한 시각에 나간다. 토글 ON = `open_notice_sends` 에 `status='scheduled'` + `scheduled_at = write_start_at` 행을 만드는 것이고, OFF = 그 대기 행을 지우는 것이다(이미 나간 이력은 남는다). 실제 발송은 dispatch 주기 때문에 오픈 시각 ±5분이다.

자동이라 **수신자와 본문이 미리 확정돼 있어야** 한다 — 행 클릭 → 인스펙터에서 수신자 고르고 초안 확인 → 토글 ON. 내용을 고치려면 껐다 켠다.

목록은 **오픈 예정 + 접수 중**(`phaseOf !== "closed"`)이다. 테스트 탭처럼 오픈 예정만 담으면 **토글을 못 켠 채 오픈된 건이 목록에서 사라져 영영 안내를 못 보낸다.** 오픈 시각이 지난 행은 보이되 비활성(클릭 무반응)이고, 인스펙터에서도 켤 수 없다. 결제까지 끝난 건은 이제 와서 안내할 이유가 없어 뺀다.

초안에서 값을 만들어 넣는 칸은 넷이고 그중 둘이 조립 URL이다.

- **모집구분은 `service_name` 그대로** — 실데이터가 이미 "2027학년도 수시모집" 형태의 완성된 문장이라 가공하지 않는다. `category`(수시/정시…)나 `admission_type`(반응형원서/공통원서/일반접수)은 모집구분이 아니다
- **접수주소**: 공통원서 → `apply.jinhakapply.com`, 그 외 → `enter.jinhakapply.com`. `entertest/target-url.ts`가 테스트 시스템에서 하는 분기와 같은 규칙이지만 **합치지 않는다** — 테스트 호스트가 바뀌어도 대학에 나가는 메일은 그대로여야 한다
- **경쟁률**: **기본으로 안 넣는다** — 목록 295건 중 59건(대학원·외국인·편입 등)이 경쟁률을 공개하지 않아, 기본으로 넣으면 그 대학 담당자에게 404 링크를 보내게 된다. 인스펙터 체크박스로 켠다. 끄면 경쟁률 줄과 함께 접수관리자 설명의 '경쟁률' 표현도 빠진다. URL은 `addon.jinhakapply.com/RatioV1/RatioH/Ratio{서비스ID}1.html`, 차수 1 고정(`closing_services`에 차수 컬럼이 없어 2차수는 운영자가 본문을 고친다)
- **접수기간**: `write_start_at ~ write_end_at`. **종료 연도는 시작과 같은 해일 때만 생략한다** — 실데이터에 종료가 1년 뒤로 적힌 건이 7개 있어(건국대·경상국립대 등), 늘 생략하면 `2026.09.07 ~ 09.11`로 멀쩡해 보이고 1년 틀린 기간이 발송된다

**본문 HTML은 `open-notices/mail-html.ts`가 만든다. `buildReplyHtml`을 쓰면 안 된다** — 그쪽은 `\n`→`<br>`만 하는데 HTML은 연속 공백을 1칸으로 접어서, 콜론을 세로로 맞춘 초안의 정렬이 무너진다. 에디터에서는 완벽하고 받은 편지함에서만 깨진다. 선두 공백과 2칸 이상 런만 `&nbsp;`로 바꾸고(단일 공백은 줄바꿈을 위해 남긴다), URL은 앵커로 감싼다. `white-space: pre-wrap`은 Outlook이 무시해서 쓰지 않는다. **구분선은 16자로 짧게 둔다** — 32자였을 때 모바일 메일에서 화면 폭을 넘어 두 줄로 갈라졌다.

**설정은 본인 담당 건만**(admin은 전체). 탭이라 `requireMenu("dev-test")` 하나가 세 탭을 다 가드해서, 안 막으면 개발·테스트 권한자 전원이 남의 담당 대학에 메일을 걸 수 있다. 판정은 `closing_services.operator_name` vs `operators.name`이고 **서버 action이 폼을 믿지 않고 DB에서 다시 읽는다**(오픈 시각도 마찬가지). 목록은 전건 보이고 설정만 막는다.

**자동이라 실패를 아무도 안 보고 있다** — dispatch 결과는 `automation_runs`에 안 남아 일일 보고에도 안 잡힌다(자료요청도 같은 사각지대). 그래서 실패는 목록 '발송실패' 배지와 인스펙터 문구로 드러낸다.

이력은 `open_notice_sends`(`service_id`는 Moa 서비스ID **정수, FK 없음** — `closing_services`는 스크랩 미러라 FK를 걸면 이력 무결성이 스크래퍼에 묶인다). dispatch는 `/api/open-notices/dispatch` — **cron-job.org 등록이 필요하고, 안 하면 자동 발송이 통째로 죽는다.**

설계 문서: `docs/superpowers/specs/2026-08-22-open-notice-mail-design.md`

## 내부관리자 학교 제출서류 발송

`/dashboard/internal-admin?tab=sms&view=submit` — 학교별 통합 PDF 를 검증하고 세종에 메일로 낸다. **검증을 통과한 파일만 보낸다.**

목록은 `03. 학교별 제출 서류` 아래 PDF 중 `완료/제출완료` 밖에 있는 것이다(최상위·진행 중). `완료/검토완료` 는 이 기능이 통과시켜 옮긴 파일(DB 행 있음)만 보이고, 사람이 예전에 검토해 둔 파일은 뺀다(2026-12-11 사용자 지시) — 통째로 빼면 통과한 파일을 보낼 길이 없다. 현황 xlsm 을 안 읽어서 현황 파일이 깨져도 이 목록은 열린다.

**[서류 검증]은 회사 PC 가 판독한다.** 버튼은 `sms_doc_submissions` 행을 `queued` 로 만들 뿐이고, 회사 PC 폴러(`scripts/sms-doc-verify`, Agent SDK)가 가져가 쪽마다 서류·발급일을 읽어 보고한다. 판정(필수 6종·조건부 2종 경고·발급기한·위탁계약서 날인 1장·순서)은 서버가 `judgeSubmission` 으로 한다. 순서가 틀리면 서버가 재정렬해 같은 파일에 덮어쓰고, 원본은 먼저 `99. 이전 자료/제출서류 원본` 에 남긴다. 통과하면 `완료/검토완료` 로 옮긴다. **폴러를 작업 스케줄러에 등록하지 않으면 검증이 영영 `검증 중…` 이다.**

**발송**은 인스펙터에서 한다(통과한 행만 폼이 열린다). 받는 사람은 윤세민·이승범 고정(지울 수 없음) + 직접 입력, 참조는 송영신 하나다(이이화 이사님 자동 참조 없음). 경고가 있으면 '경고를 확인했습니다' 를 체크해야 [발송]이 켜진다. 보내는 사람은 로그인 운영자 메일함이고 첨부는 그 PDF 하나(3MB 넘으면 업로드 세션). 보낸 뒤 파일을 `완료/제출완료/{접수|PIMS|접수+PIMS}` 로 옮긴다 — 현황표 `_학교` 에서 하위 폴더를 못 정하면 메일은 `sent`, 이동만 실패로 남는다. 같은 이름이 이미 있으면 그 파일을 99 로 먼저 비킨다(덮어쓰지 않는다).

**검증 뒤 파일이 바뀌면(eTag ≠ `verified_etag`) 발송을 막는다** — 통과 행에도 [다시 검증]이 있다. 판독 중에 파일이 바뀌어도 통과로 굳히지 않는다(이동 전 eTag 대조). 판독이 쪽을 빠뜨리거나 겹치면 실패다 — 재정렬이 그 쪽을 세종 제출본에서 조용히 지우기 때문이다. **발송 때 발급기한을 오늘 기준으로 다시 본다**(통과와 발송 사이에 며칠이 낄 수 있다). **발송은 선점한다**(`passed → sending` 조건부 update) — 두 사람이 동시에 눌러도 세종에는 한 통만 가고, 메일이 실패하면 `passed` 로 되돌린다. 현황표에 같은 학교가 여러 줄이면 접수·PIMS 를 OR 로 본다. **진행 상황을 화면이 말한다** — 배지가 `대기 중`·`판독 중` 으로 갈리고, 행과 인스펙터에 `요청 HH:mm, n분째`·`HH:mm 시작, n분째` 가 붙으며, 대기 2분·판독 10분을 넘으면 무엇을 확인할지(판독 프로그램 등록·PC 전원)를 빨간 글씨로 적는다. **[서류 검증]이 접수되면 그 파일의 인스펙터가 열려 진행 단계(요청 접수 → 회사 PC 판독 → 판정·결과)를 보여 주고, 통과하는 순간 같은 자리에 판독 결과와 발송 폼이 뜬다** — 새로고침 없이 거기서 바로 보낸다. 인스펙터가 진행 중인 파일을 보고 있으면 5초, 목록만 보고 있으면 15초마다 저절로 다시 받는다(새로고침마다 SharePoint 목록을 읽어서 느슨하게 둔다). 다시 검증 중이면 지난 판독 결과 대신 진행 단계를 보인다. '몇 분째' 는 서버가 목록을 만든 시각(`listSubmitRows` 의 `now`) 기준이다 — 렌더 중 `Date.now()` 는 React 순수성 규칙에 걸린다. `MAIL_DRY_RUN=true` 면 메일·이동 없이 상태는 `passed` 로 두고 `error` 에 `MAIL_DRY_RUN — 실제로 보내지 않았습니다` 만 남긴다.

마이그레이션 `20261210b_sms_doc_submissions` 는 **앱보다 먼저** 적용한다. 설계: `docs/superpowers/specs/2026-12-10-sms-doc-submit-mail-design.md`

## 백업 요청 서비스 검색 (원서접수 + 발표)

백업 요청의 서비스 검색은 두 시스템을 **한 검색창**에서 찾고 `[원서]`/`[발표]` 배지로 구분한다.

- **원서접수**: `closing_services` (Moa 스크래핑. 신규 적재 + **바뀐 값 갱신**, 스크랩에서 빠진 건은 남는다 — 지우지 않는다)
- **발표**: `announcement_services` (합격자통합관리시스템 자료, 붙여넣기 업로드)

발표 서비스를 `closing_services`에 섞으면 스크래핑 인제스트가 관리하는 테이블을 오염시키므로 별도 테이블이다.
업로드는 **서비스목록** 페이지 `+ 발표 서비스 일괄등록`(연락처 일괄등록과 같은 붙여넣기 방식) —
자료가 '발표 회차' 단위라 같은 서비스가 여러 줄로 오므로 `features/announcement-services/paste-parse.ts`가
서비스ID 기준으로 합치고 최근 발표일만 남긴다. 검색 후보 범위는 **올해−2년**(고정 연도 아님).

후보 키는 두 소스 모두 `String(service_id)` — 저장된 요청을 되읽을 때 같은 규칙으로 만들어지므로
(`backup-requests/queries.ts`) 접두사를 붙이면 기존 요청 편집이 깨진다.

## 업무배정 (총괄장 대학배정 · 관리 업무배정)

배정 원장(`assignments`)은 **배정 엑셀이 정본**이고 DB는 그 미러다. 시트 넷이 운영자 배정을 담는다 — `02. 배정리스트` / `03. 대학원` / `04. PIMS` / `06. 성적산출`. 업무종류 → 시트는 `schemas.ts` 의 `SERVICE_KIND_SHEETS` 하나가 답하고, `queries.ts` 의 `SHEET_NAMES` 가 거기서 파생된다.

**화면이 둘이고 권한이 갈린다.** 총괄장 `대학배정`(`/dashboard/assignments`)은 *누가 무엇을 맡고 있는가* 를 전원이 보는 자리이고, 관리 `업무배정`(`/dashboard/work-assignment`, **adminOnly**)은 *누구에게 얼마나 줄 것인가* 를 정하는 자리다. 가드는 `requireMenu(slug)` 하나뿐이다 — 페이지가 `permission === "admin"` 을 따로 보면 `canViewMenu` 와 두 벌이 되어, 한쪽만 바뀌는 날 메뉴는 숨었는데 주소로는 열린다.

**업무 흐름은 2월 종료 → 3월 연간 배정 → 이후 모니터링**이다. 그래서 연간 배정(`assignment-year-rollover`)에 **cron 이 없다** — 수동 버튼이다. 중간에 들어오는 서비스만 건건히 배정한다.

탭 셋: **배정현황**(기본) · **3월배정** · **신규배정**. 이름이 업무 흐름을 그대로 부른다 — 연간 배정은 3월에 하는 일이고, 그 뒤에 들어오는 것이 신규배정이다(#1214).

### 건수 원천이 학년도로 갈린다

`FROZEN_IMPORT_LAST_YEAR = 2026` 이 경계다. **시계가 아니라 데이터의 사실**이라 해가 넘어가도 안 움직인다 — `services` 는 구글 시트 임포트가 2026-02-28 에 멈춘 표이고(2026학년도 2,511건 ↔ `closing_services` 2건), `closing_services` 는 살아 있는 미러다(2027학년도 983건 ↔ `services` 0건). 과거 학년도는 담당자도 `services.operator_email` 에서 온다(99.0% 채움). **과거에는 목표·편차를 내지 않는다** — `operators.tenure_group` 이 오늘 값 하나뿐이라 그때 존재한 적 없는 목표가 나온다.

원천이 바뀌면 **화면이 그걸 말해야 한다.** 2,511 → 983 은 말 안 하면 '물량 60% 감소' 로 읽힌다.

**서비스 물량 카드는 원천 총량이지 사람별 건수의 합이 아니다.** 건수 키가 `대학|업무종류` 뿐이라 하위유형이 갈린 대학(수시는 A, 정시는 B)은 **양쪽 모두에게 전량이 붙는다** — 실측 2026-09-22 로 그런 키가 36개였고 사람별 합 1,307 이 원천 1,112 보다 210건 컸다. 총량으로 두면 `안 붙음` 카드와 분모가 같아져 '1,112 중 15건이 안 붙었다' 로 읽힌다. 사람별 열(`서비스 건수`·밀도·목표 대비)은 그 36개 키에서 여전히 과대평가다 — 정확히 나누려면 건수를 하위유형까지 세야 하는데, 마감 `category` 25종과 원장 `subtype` 5종이 다른 어휘라 별칭 표를 하나 더 만들어야 한다.

**담당 대학·서비스 물량 카드는 시트별로 갈라 적는다**(`SheetBreakdownCard`). 모양은 운영리포트 `계약 체결`(`ContractSheetCard`) 그대로 — 카드 머리가 총계를 들고 그 아래 세로 구분선으로 칸을 나눈다(사용자 지시 2026-09-23: 카드 **아래** 따로 표를 뒀더니 같은 숫자를 두 군데서 말했다). 칸이 넷이라 두 카드가 **두 칸씩** 쓰므로 KPI 그리드가 `md:grid-cols-5` 다(배정 대상 1 + 담당 대학 2 + 서비스 물량 2). 좁은 화면에서는 셋 다 한 줄씩 쓴다 — 한 칸짜리 카드가 혼자 남으면 그 옆이 빈 채로 줄이 바뀐다.

**칸의 합은 카드 머리보다 크다** — 한 대학이 원서접수·PIMS·성적산출에 동시에 걸려 있어 467곳 ↔ 295곳이다. 맞추려고 대학을 한 시트에만 넣으면 그 대학의 다른 업무가 사라지므로, 카드 묶음 아래 한 줄이 그 이유를 적는다. 총계는 카드와 **같은 `summary` 객체**를 쓴다 — 거기서 다시 세면 두 숫자가 갈린다. 건수 원천이 그 업무를 아예 안 들면 `원천 없음` 이다(성적산출) — 0 은 '일이 없다' 라서 못 센 것과 갈라 적는다.

**`안 붙음` 은 카드가 아니라 카드 묶음 아래 문구다**(사용자 지시 2026-09-23) — 숫자 하나뿐인 카드가 옆의 시트별 카드 높이에 맞춰 늘어나 속이 빈 채로 서 있었다. **0 일 때도 적는다**: 0 을 지우면 '안 붙은 것이 없다' 와 '아직 안 세어 봤다' 가 화면에서 같아지고, 231건이 사라진 것을 못 봤던 이유가 바로 그것이다. 0 이 아닐 때만 무엇을 하라고 덧붙인다. 숫자는 **한 텍스트 노드에** 넣는다 — `<span>` 으로 쪼개면 사람이 읽는 문장은 같아 보여도 그 문장을 텍스트로 집을 수 없다. 상담앱은 칸으로 안 세우지만(사용자 지시 2026-09-22) 그 칸 25개는 담당 대학 총계에 그대로 든다.

### 대학명은 원천마다 다르게 불린다 — 읽을 때 원장 쪽으로 맞춘다

실측(2026-09-21)으로 마감 983건 중 **231건(23.5%)** 이 어느 담당자에게도 안 붙고 있었다. 표의 합만 보면 멀쩡해서 아무도 못 봤다. `canonicalUniversity(name, workKind)` 가 세 단계로 맞춘다.

1. **별칭**(`university-aliases.ts`, 19줄) — 사람이 확인한 것만. `한양대학교 대학원` → `한양대학교(서울)`(원장 대학원 칸이 (서울) 하나뿐), `한경대학교` → `한경국립대학교`(2024 교명 변경), `독학학위제` → `평생교육진흥원(독학사)`. **규칙보다 먼저** 본다 — 순서가 반대면 `한양대학교 대학원` 이 원장에 없는 `한양대학교` 가 된다
2. **대학원 접미사 규칙** — `category` 가 이미 대학원이라고 말하므로 이름 끝의 `대학원` 은 중복이다. `성균관대학교 대학원` → `성균관대학교`. 괄호 안 캠퍼스는 남긴다(`동국대학교(서울) 대학원`)
3. **물량이 아닌 대학 제외** — `진학대학교` 는 테스트 대학이다(`엔터 결제 테스트`·`웹 모의해킹 테스트`)

**원장은 안 건드린다.** 엑셀이 정본이고 마감·발표가 미러라, 미러 쪽 표기만 옮긴다. 정규화는 건수·구간·과거 담당 칸 **셋이 같은 함수**(`cellOf`)를 쓴다 — 한 곳만 고치면 키가 어긋나는데, 그건 에러가 아니라 '그 사람은 아무것도 안 맡았다' 로 화면에 나온다.

그리고 **남은 것을 화면이 말한다**(`unmatchedVolume` → 배정현황 배너, 0이면 안 띄운다). 규칙보다 이 배너가 오래 간다 — 이게 없어서 23.5%가 사라진 것을 못 봤다. 별칭은 DB 표가 아니라 **커밋된 상수**다: 연 몇 회 바뀌는 값이라 마이그레이션·RLS·관리 화면을 세울 만큼 움직이지 않고, 새 갈림은 배너가 알려 준다. 30줄을 넘거나 배포 없이 고쳐야 하면 그때 표로 올린다.

### 신규배정 — 줄이 되는 규칙

줄의 출처가 셋이고 규칙이 다르다: ①원장 미배정 칸 ②원장 '연결 안 됨'(**요청 버튼 없음** — 고칠 것은 주소다) ③마감에 있고 원장에 없으며 **아직 시작 전**.

③의 시작 전 조건이 핵심이다. 조건 없이 세면 26개가 뜨는데 그중 23개가 표기 갈림이라 **늘 켜진 경고등**이 된다. 그래도 **거르지 않고** 비슷한 이름을 나란히 적는다(공통접두사 4자 — 실측 분포에 2·3자가 없어 빈 구간이 경계를 그어 줬다). 걸러 버리면 `서울대학교 시흥캠퍼스` 같은 진짜 새것이 조용히 사라진다.

한 줄이 네 물음에 답한다 — 어느 시트에 / 언제 시작 / 어느 그룹에 / **그때** 여유가 있나. 마지막은 `workloadWindows` 에 **서비스 시작일**을 넘겨 다시 잰다. '지금 여유 있나' 를 보면 12월 서비스를 9월 부하로 판단한다.

### 판정은 폴러가, 승인은 사람이

`[배정 요청]` 은 원장을 바꾸지 않는다 — `assignment_propose_requests` 에 적재하고 회사 PC 폴러(`scripts/assignments/propose-local.mjs`, Agent SDK)가 가져가 판정한다. 결과는 3월배정 탭에 배치로 쌓이고, **적용 전까지 원장은 그대로이며 반려가 기본 선택지**다. server action 에는 라우트 가드가 없어 `requireAdmin` 을 거기서 다시 본다.

원장을 쓰는 server action 은 **두 주소를 짝으로** 다시 그린다(`paths.ts` + `__tests__/paths.test.ts`) — 라우트가 갈린 뒤 한쪽만 그리면 승인한 배치가 계속 pending 으로 보이고, 에러는 안 난다.

**백업자는 배정이 아니다.** 시트 블록의 여섯 번째 칸이 백업자인데 파서가 이를 하위유형으로 읽어 원장에 넣고 있었다(`parse.ts` 의 `isBackupLabel`). 2027학년도는 그 칸이 비어 있어 드러나지 않았고, 2026학년도엔 22행이 차 있었다 — 채워졌다면 `원서접수|백업자|운영` 이 부하를 부풀리고 제안의 이동 대상이 됐을 것이다.

**반려는 그 학년도를 닫지 않는다.** 새 연간 제안을 막는 것은 **검토 대기(pending)** 배치뿐이다 — DB 의 부분 유니크가 pending 에만 걸려 있는데 조회가 전 상태를 막고 있어서, 한 번 반려하면 그 학년도에 다시는 제안을 만들 수 없었다(#1212, `hasPendingAnnualBatch`).

**확정된 원장은 `(앱) 배정확정` 시트로 내보낸다**(총괄장 대학배정의 `ExportAssignments`, #1213). PIMS 는 하위유형 두 칸(FULL·환충)으로 나가고, **백업자는 안 나간다** — 배정이 아니기 때문이다.

`assignment-unassigned-sweep`(평일 09:30)은 **감지만 한다** — 요청을 만들지 않는다. 누구에게 줄지는 신규배정에서 사람이 정한다.

설계 문서: `docs/superpowers/specs/2026-09-21-work-assignment-menu-design.md`

## /dashboard/ops-weekly — 운영부 주간업무보고

운영자가 매주 자기 보고서를 쓰고, 당번이 모아 [최종 보고] 한다. A1 은 **작성·제출·최종 보고·관리자 설정**, A2 는 **알림 발송**, A4 는 **작업진행현황 개발/테스트 구분 수집**이다. 엑셀/워드 저장(A3)은 뒤 PR 이다.

**slug 는 `ops-weekly`** 다 — 이미 자동화 잡 id `weekly-report`(본부 차주보고)가 있어 같은 이름을 쓰면 두 기능이 한 이름으로 섞인다.

**작성 대상은 운영1·2팀 활성 운영자에서 부장·팀장을 뺀 명단**이다. 거기에 관리자 설정의 **영구 제외 목록**(테스트 계정 등)을 더 뺀다. 부장·팀장이 보고서를 써야 하면 직급을 바꾸지 않고 **작성 포함 목록**(`ops_weekly_settings.included_writer_emails`)에 넣는다 — 관리 › 작성 제외 표에 부장·팀장도 행으로 나오고 기본이 제외(ON)라, OFF 하면 포함 목록에 든다. 제외 목록이 포함보다 앞선다. 그 주만 빼는 기능은 없다 — 휴가인 사람은 미리 작성한다.

**주차는 본부 기준(목요일이 속한 달·주)** 이고 자동 데이터 창은 그 주 월~일이다. 주는 **직전 주 보고가 끝나면 즉시, 늦어도 월 00:00 에** 열리며 cron 이 아니라 **접근할 때 만든다**(`ensureWeek`).

**자동 항목은 당번의 [최종 보고] 때 전원 것을 한꺼번에 굳힌다**(`freeze.ts`). 제출 때 고정되는 것은 손으로 쓴 내용뿐이고, 제출했어도 최종 보고 전까지 자동 항목은 열 때마다 새로 계산한다. 제출 때 굳히면 수요일 수집 전에 낸 보고서가 `구분 미확인` 으로 굳고, 같은 주 보고서끼리 기준 시각이 갈린다. **굳히기가 하나라도 실패하면 보고하지 않는다** — 앞선 보고서는 이미 굳었을 수 있지만, 주는 open 으로 남고 `week-reported` 도 안 나간다. 다시 누르면 전원을 다시 굳힌다(일반 주. 정정 주는 비어 있는 것만 채운다). **정정 뒤 다시 보고해도 굳은 값은 그대로다** — 비어 있는 스냅샷만 채우고, 다시 작성 요청도 스냅샷을 지우지 않는다.

**확장 자리 둘.** `emitOpsWeeklyEvent` 의 `OPS_WEEKLY_HOOKS` 는 A2·A3 이 훅을 등록할 자리다(`all-submitted`·`report-returned`·`week-reported`). `ops_weekly_dev_status` 는 A4 가 수요일 09:30 회사 PC 작업으로 채운다. 구분은 셋이다 — `dev`(테스트 오픈 `-`) · `test`(테스트 오픈 일시) · `deployed`(리얼배포 일시, 테스트 오픈과 무관). `deployed` 인 시작 전 서비스는 개발·테스트·미확인 어디에도 넣지 않고, 오픈 주가 오면 접수기간으로 차주 오픈 예정에 든다. 비어 있으면 개발/테스트 구분은 `구분 미확인` 이다.

**A2 알림은 다섯 때에 나간다**(`features/ops-weekly/notify/`). 작성 요청(수 10:00, 작성 대상 전원) · 독촉(목 12:00·17:00, 미제출자) — 둘은 자동화 잡 `ops-weekly-request`·`ops-weekly-remind` 이고 **cron-job.org 등록이 필요하다**. 전원 제출(당번) · 다시 작성 요청(그 운영자, 당번→본인) · 최종 보고(받는 사람, 당번 메일함에서) 셋은 `OPS_WEEKLY_HOOKS` 의 훅이고 결과는 이벤트 잡 `ops-weekly-notify` 로 `automation_runs` 에 남는다. 작성 요청·독촉은 **본인 메일함→본인**이라 발신 권한 문제가 없다. **목 17:00 뒤로는 자동 독촉이 없다** — 제출 현황의 [미제출자에게 알림](`remindPending`, 당번·관리자)으로 사람이 보낸다. 이력은 `ops_weekly_notices`(`week_id, slot, recipient` 유니크) — 같은 슬롯에서 `sent`·`dry_run` 인 사람은 다시 안 보내고 `failed` 만 다시 보낸다(cron 재시도가 중복 메일이 되지 않게). 수동 알림은 누를 때마다 슬롯이 새로 생긴다. 받는 사람이 0명이면 최종 보고 확인창이 경고한다(보고는 막지 않는다). `OPS_WEEKLY_NOTIFY_DRY_RUN=true` 면 발송 없이 이력만, `OPS_WEEKLY_TEAMS_CHAT_ID` 가 있으면 작성 요청을 그룹채팅에도 올린다(없으면 메일만, 실행 메시지에 적힌다). `@/lib/microsoft` 는 `notify/deliver.ts` 한 곳만 부른다(`no-outbound.test.ts`). 설계: `docs/superpowers/specs/2026-11-21-ops-weekly-a2-notify-design.md`

**그림은 비공개 버킷이다.** DB 엔 `<img data-ops-path>` 경로만 저장하고 화면에 낼 때 `signProjectEntries` 로 1시간 서명 URL 을 채운다. 두 방향 모두 `note-images.ts` 한 곳을 거친다.

**받는 사람 `no-menu` 경고는 `canViewMenu` 를 거친다.** 주간보고가 admin 전용·지정자 전용이 아닌 지금 정책에서는 나지 않는다. 정책이 바뀌는 날을 위한 경고다.

**순번표 교체는 SQL 함수 `ops_weekly_replace_rotation`** 이 한다(PostgREST safeupdate 가 WHERE 없는 delete 를 거부하므로 `where true`, 한 트랜잭션). 이미 열린 주의 당번은 안 바뀐다.

**admin 은 정정으로 연 주에서만 남의 보고서를 고친다.** 보고가 끝난 주는 잠긴다. 정정과 당번 지정은 관리 탭에서만 한다(전체 현황 표·당번 지정 칸) — 제출 현황에는 둘 다 없다.

**화면은 역할 탭 셋으로 갈린다.** 내 보고서(작성 대상 명단에 있을 때만) · 제출 현황(그 주 당번·관리자는 다루고, 받는 사람은 보고가 끝난 주만 읽는다) · 관리(관리자). 역할이 하나뿐이면 탭 줄을 그리지 않고, 볼 화면이 하나도 없으면 안내 화면(`이 주에 볼 수 있는 화면이 없습니다` + 주 이동)이다. 주소 어휘는 그대로여서 `tab` 값 여덟이 역할을 정한다(`settings` 가 관리, `submit` 은 내 보고서의 제출 탭) — 새 파라미터는 `section` 하나다. 관리는 왼쪽 메뉴 일곱 칸(전체 현황 · 받는 사람 · 당번 지정 · 당번 순번 · 프로젝트·TF · 작성 제외 · 지정 안된 서비스)이고, 사람을 고르는 칸 넷(당번 지정·받는 사람·당번 순번·작성 제외)은 조직·권한 목록 같은 표에 행 끝 **ON | OFF 토글**이다(`RosterTable` + `OnOffToggle`, 자동화 메뉴의 자동 실행 토글과 같은 모양) — 고르는 상자·체크박스·추가/빼기 버튼을 쓰지 않는다. 당번은 비우는 action 이 없어 켜진 행의 OFF 가 잠기고 다른 행을 켜면 넘어간다. 받는 사람은 명단 밖 이메일 직접 입력 칸이 없다(이미 들어 있는 명단 밖 주소는 행으로 남아 끌 수 있다). 받는 사람 후보는 작성 명단이 아니라 운영1·2팀 활성 전원(부장·팀장 포함, `recipientCandidates`)이다. 순번만 여러 번 옮긴 뒤 [순번 저장]으로 한꺼번에 저장하고, 나머지는 누르면 바로 저장한다. `?section=` 을 `history.replaceState` 로 바꾸며(서버를 안 다녀온다) 칸을 모두 마운트한 채 `hidden` 으로 숨긴다 — 입력 중인 폼이 남는다. 주 이동 링크는 `section` 을 들고 가지 않아 이동하면 전체 현황으로 돌아간다. 하위 탭과 같은 이유로 주 이동·역할 탭을 누르고 로딩이 끝나기 전에 메뉴를 누르면 그 이동이 취소된다(다시 누르면 된다). 화면 이름 `합격자 발표` 가 데이터의 `pims` 이고 `AREA_LABEL` 은 그대로다 — 화면 라벨은 `AREA_TAB_LABEL` 이다.

**전체 보고(`?op=all`)는 작성자 전원과 남의 보고서를 열 수 있는 사람이 본다**(머리띠 `내 보고서 | 전체 보고서` 토글 — 오늘 할 일의 `내 업무 | 전체 업무` 와 같은 모양, 작성자가 아니면 내 보고서 칸은 비활성). **기본 선택은 역할로 갈린다** — 운영자는 내 보고서, 관리자·그 주 당번은 op 없이 열면 전체 보고서다(명단 밖 관리자는 탭 없이 열면 여전히 제출 현황). 그래서 관리자·당번이 내 보고서를 고르면 `?op=me`(`MINE_OP`)가 붙어 주 이동·하위 탭 링크에 실려 다닌다 — 안 붙이면 주를 넘길 때마다 전체 보고로 돌아간다. 전원 것을 `all-view.ts` 가 `AutoSnapshot`·`ReportDetail` 모양으로 합쳐 같은 볼 것 칸에 읽기 전용으로 넘긴다 — 같은 서비스는 한 행에 담당자를 모으고, 그 사람이 뺀 건은 그 사람 담당에서만 빠지며, 카드는 같은 서비스를 한 번만 센다. 쓸 것 칸 자리는 사람별 영역 특이사항, 프로젝트·TF 탭은 모아보기다. 원천은 `loadAutoSnapshots` 로 한 번만 읽는다(굳은 보고서는 그 스냅샷). `op` 자리를 빌린 이유는 주·하위 탭·KPI 링크가 그대로 들고 다니기 때문이다. 설계: `docs/superpowers/specs/2026-11-21-ops-weekly-all-reports-design.md`

**남의 보고서는 그 주 당번·관리자·보고가 끝난 주의 받는 사람만 연다.** `?op` 를 받아들이는 자리는 `pickViewed` 하나다 — 허용되지 않았거나 명단 밖 이메일이면 본인 보고서이고, 본인도 명단 밖이면 제출 현황(제출 현황 권한도 없으면 안내 화면)이다. 남의 보고서는 제출 현황의 [보기]로 열고, 볼 때 영역 탭 위에 제목 `{이름}님의 보고서` 와 그 위 `‹ 제출 현황` 이 붙는다(머리띠에는 없다 — 주 이동과 섞이지 않게). 남의 보고서인지는 `op` 가 아니라 `viewed ≠ 본인` 으로 가른다 — `op=me` 도 op 이기 때문이다. 서버는 권한 없는 탭의 데이터를 읽지 않으며, 클라이언트 컴포넌트에는 주 행을 통째로 넘기지 않는다 — 넘긴 객체는 화면에 안 그려도 키가 모두 RSC 응답에 실려 브라우저로 간다. 그래서 머리띠는 `headerWeekOf`(`week_start`·`status`·`reported_at` 셋)만 받고 당번 총평은 실리지 않는다. 받는 사람 판정은 서버가 service role 로 명단을 읽어 불리언 하나만 내보낸다(명단은 화면에 내리지 않는다). **열람 제한은 화면 정리다. 보안 경계가 아니다.** 보고 내용 표(`ops_weekly_weeks`·`ops_weekly_reports`·프로젝트 항목 등)의 select 정책이 `using (true)` 라 로그인한 사람은 브라우저에서 DB 를 직접 읽을 수 있다. 같은 부서의 업무 보고라 정책은 그대로 둔다. 설정·받는 사람 표(`ops_weekly_settings`·`ops_weekly_recipients`)만 admin 이 읽는다.

**내 보고서는 영역 탭 + 본문이 전체 폭이고, 제목 줄 오른쪽 끝 `[특이사항]`(헤더 액션 표준 `HEADER_ACTION_CLASS` — 제출완료 와 같은 색·크기, `WritePanelToggle`)을 누르면 오른쪽 쓸 것 칸(특이사항·직접 추가)이 열린다** — 제목 줄 → 표 간격은 네 탭 모두 목록 표준(`ListPattern` 머리 `mb-4`)과 같은 `gap-4`, 열림 상태는 `ReportLayout` 이 context 로 내린다(`ReportLayout`, lg 미만은 목록 위에 쌓임 — 예전 `[목록 | 쓰기]` 는 없앴다). 쓸 것 칸은 닫혀도 언마운트하지 않는다. 영역 탭(`AreaTabs`)은 넷 — 원서접수 · 합격자 발표 · **프로젝트·TF** · 휴가·외근 — 이고 **본인 보고서에서만 맨 끝에 `제출` 탭**(`tab=submit`)이 붙는다. 프로젝트·TF 탭은 프로젝트 절과 TF 절을 위아래로 담고(**TF 절은 맡은 TF 가 있거나 이미 쓴 TF 특이사항이 있을 때만**, `shownProjectKinds`, 제출 탭 요약도 같은 함수), 특이사항(프로젝트 특이사항·TF 특이사항)은 다른 탭처럼 `[특이사항]` 으로 여는 쓸 것 칸에 있다(직접 추가는 없다). 제출 탭에만 `[특이사항]`·쓸 것 칸이 없다. 주소 `tab=tf` 도 이 탭이다. 서랍·요약 카드는 없앴다(2026-11-23). **흐름은 영역 탭에서 보고 쓰기 → 제출 탭에서 검토 → 제출**이다(2026-11-23 사용자 판단 — 영역마다 누르던 `[이 영역 확인]`·`확인 n/5`·`남은 확인` 과 '다섯 영역을 다 확인해야 제출' 조건은 *작성이 아니라 절차* 라 없앴다. `checked_tabs` 컬럼은 남아 있지만 읽고 쓰지 않는다). **제출 탭(`SubmitTab`)** 은 영역 넷의 `자동 n건 · 직접 n건`(탭 제목과 같은 `areaCounts` 하나 — 둘이 갈리면 안 된다) · 금주/차주 특이사항(빈 칸은 `없음`) · 프로젝트·TF 항목을 보여 주고, 묶음 머리를 누르면 그 영역 탭으로 간다. **제출(`SubmitBar`, 버튼 `제출완료`)은 이 탭 맨 아래 한 곳뿐**이다 — 머리띠에는 없다. 제출 탭이 없는 화면(전체 보고·남의 보고서)에서 `tab=submit` 이면 원서접수를 보인다(`visibleArea`). 머리띠(`WeekHeader`)에는 내 상태 배지 · `제출 n/m · 당번` 이 붙는다(보고서 화면에서만 — 제출 현황·관리는 아래 표가 같은 것을 보여 줘서 머리띠에 적지 않는다). 설계: `docs/superpowers/specs/2026-11-23-ops-weekly-submit-tab-design.md`(이전 `2026-11-23-ops-weekly-submit-gate-layout-design.md`). 영역은 `history.replaceState` 로 바꾸고(서버를 안 다녀온다) 모든 영역 패널을 마운트한 채 `hidden` 으로 숨긴다 — 입력 중인 폼과 저장 대기를 지키는 장치라 언마운트로 바꾸지 말 것. 보고서 화면의 머리띠 주 이동(‹/›)은 그 시점의 주소 영역을 따라가서, 영역을 클라이언트에서 바꾼 뒤에도 현재 영역이 유지된다. KPI 카드도 영역과 하위 탭을 클라이언트에서 바꾼다.

**원서접수·합격자 발표는 칸별 하위 탭이고 선택은 `?sub=` 다.** `history.replaceState` 로 바꾸므로 서버를 안 다녀오고(`router.replace` 는 RSC 를 다시 받는다), 입력 중인 폼이 남도록 비활성 패널도 `hidden` 으로 마운트해 둔다. 주·탭 링크는 `sub` 를 들고 가지 않아 이동하면 기본 칸으로 돌아간다. **Next 16 은 이동 중에 `replaceState` 가 불리면 그 이동을 취소한다** — 이전/다음 주를 누르고 로딩이 끝나기 전에 하위 탭·영역 탭·KPI 카드를 누르면 주 이동이 사라진다(다시 누르면 된다). 하위 탭 줄의 id 는 영역별 `ops-subtabs-{영역}` 이다(`subTabsIdOf`) — 영역 패널이 모두 마운트돼 있어 id 가 하나면 겹친다. 구분이 수집되기 전 주의 첫 칸은 `개발 중`이 아니라 `운영 중`이다(`defaultAppSub`).

**개발 중·테스트 중·운영 중 카드와 차주 오픈/마감의 두 칸 아래에는 대학구분 칸**(4년제·2년제·대학원·기타·직접, 0 인 칸은 뺀다 — `stageBreakdowns`)이 세로선으로 갈려 균등 배열로 붙는다. 보고서 화면에는 '담당자가 안 맞아 안 붙은 서비스' 안내를 내지 않는다 — 관리 › 지정 안된 서비스에서 본다. 카드 숫자와 같은 식(뺀 건 제외 + 직접 추가)이라 칸의 합이 카드 숫자다. 전문대는 2년제, 초중고교·학위취득 등은 기타다.

**새 화면 메뉴 `주간업무보고(신규)`(`/dashboard/ops-weekly-v2`, slug `ops-weekly-v2`, adminOnly)** 가 기존 메뉴 바로 아래 있다(2026-11-25 사용자 지시 — 기존 메뉴를 바꾸지 말고 새 메뉴로). 데이터·권한·본문은 기존과 같고(`_screen.tsx` 의 `renderOpsWeekly(variant)` 를 두 page 가 부른다) **머리와 카드만 다르다**: 운영리포트처럼 제목 `주간업무보고` + 그 주 일정, 오른쪽 `[내 보고서][전체 보고서]` `[이번 주][다음 주]`(달력의 이번 주, ‹ › 없음 — `WeekHeaderV2`). 범위 버튼은 켜진 칸 검정·호버 검정 음영, 주 버튼은 켜진 칸 vermilion·호버 빨간 음영이다(사용자 지시 — 버튼 호버 검정 표준의 예외). **새 메뉴는 관리자·당번도 작성자면 내 보고서가 기본이다**(`loadOpsWeeklyPage` 의 `mineByDefault`, 명단 밖 관리자는 본인 보고서가 없어 그대로 전체 보고). 역할 탭 줄(내 보고서·제출 현황·관리), 상태·제출·당번, 안내 줄(지난주·잠김·다시 작성 사유), 카드 위 캡션은 뺐다(2026-11-25 사용자 지시, 기존 메뉴에는 그대로), 카드 8장 운영 중 · 개발 중 · 테스트 중 · 차주 오픈 예정 / 합격자 발표 · 성적산출 · 휴가·외근 · 차주 마감 예정(`WeeklyKpiRowV2`·`computeKpisV2`, 성적산출은 데이터 연결 전이라 `연결 전`·링크 없음). 링크가 자기 메뉴에 머물도록 `opsWeeklyHref` 의 마지막 인자 `path` 를 쓰고, 클라이언트 부품은 `OpsPathProvider`(기본값이 기존 주소)에서 읽는다 — 새 링크를 만들 때 `path` 를 빠뜨리면 새 메뉴에서 누른 링크가 기존 메뉴로 넘어간다. 보고서를 바꾸는 action 은 `OPS_WEEKLY_PATHS` 의 주소(기존·신규·대시보드 셋)를 모두 다시 그린다. 알림 메일 링크는 기존 메뉴로 간다.

**대시보드 메뉴 `주간업무보고(대시보드)`(`/dashboard/ops-weekly-v3`, slug `ops-weekly-v3`, adminOnly)** 가 신규 메뉴 바로 아래 있다(2026-12-02 — 다듬는 동안 관리자만, 화면은 작성자 기준). 머리·데이터·권한은 신규 메뉴와 같고(`renderOpsWeekly("v3")`, `mineByDefault`), 보고서 쪽 본문만 한 장짜리 `DashboardView` 다 — 배치는 사용자가 고른 시안 E안(`~/개발/build/Search/주간업무보고_시안/E_운영콘솔/`)을 따르고 **색은 콘솔 토큰 그대로**다: 상태 줄 → KPI 같은 폭 4장(원서접수 · 합격자 발표 · 프로젝트·TF · 기타) → [이번 주 업무 2/3 | 팀별 제출 진행] → [차주 요일별 오픈·마감 | 특이사항 `금주|차주` 토글 | 다음 주 계획(읽기 전용)] → 프로젝트·TF → 제출(본인 보고서만). **구분은 넷이고 기타 = 휴가 · 외근·미팅(외근·출장·교육 + 기타 직접 추가, 배지는 `leave_kind` 또는 `직접`) · 성적산출(연결 전)**, 세부는 묶는다 — 준비 중 = 개발·테스트·구분 미확인, 차주 일정 = 오픈·마감 — 한 표에 합치고 행 앞 배지로 원 구분을 적는다(`GroupedAutoTable`). **숫자와 묶음은 `features/ops-weekly/dashboard.ts` 한 곳**에서 나온다(KPI 와 목록이 갈리지 않게, 기타는 뺀 건도 센다). 쓰기는 기존 부품·action 그대로다(빼기·메모·직접 추가·`saveAreaNote`·`ProjectTab`·`SubmitBar`) — 특이사항은 금주·차주를 함께 저장하므로 토글로 숨긴 쪽 textarea 도 마운트해 둔다. 자동 항목 key 가 `closing:{service_id}` 하나라 **같은 서비스가 차주 일정에 오픈·마감 두 줄로 나오고 빼기·메모도 함께 바뀐다** — 저장 구조를 안 바꾸려고 받아들였다(React key 만 `배지:key`). 대시보드 하위 키(`running|prep|next|other` 등)는 기존 `?sub=` 와 어휘가 달라 `resolveDashSelection` 이 따로 푼다. 로더는 `teamProgress`(숫자만, 늘)·`pendingNames`(남의 보고서를 볼 권한이 있을 때만) 두 칸을 더 내린다. 8주 추이·지난주 대비는 아직 없다(다음 단계). 새 링크는 다른 판과 같이 `path` 필수. 설계: `docs/superpowers/specs/2026-12-02-ops-weekly-dashboard-design.md`

**상단 KPI 줄 → 영역 탭 줄 → 표 제목 줄(제목·하위 탭, 휴가·외근은 제목) → 표 머리줄이 lg 이상에서만 차례로 고정된다.** 영역 탭 줄은 `--ops-kpi-h` 에, 제목 줄(`StickyTitle`)은 `+ --ops-area-h` 에, 머리줄(`STICKY_THEAD_CLASS`)은 `+ --ops-title-h` 에 붙는다 — 각 높이는 그 막대가 재서(`useHeightVar`, 영역 탭 줄은 `ReportLayout`) 변수로 알린다. 표를 감싼 `overflow-x-auto` 는 lg 에서 푼다(`TABLE_SCROLL_CLASS`) — 가로 스크롤 상자는 sticky 를 그 안에 가둬 머리줄이 안 붙는다. 대시보드 셸의 content div 와 그 그리드가 lg 미만에서도 스크롤 박스라 sticky 가 그 안에 갇힌다. 고정된 줄의 높이는 `StickyKpiBar` 가 스크롤 컨테이너의 `--ops-kpi-h` 로 알리고, 스크롤 목적지(하위 탭 줄)는 그만큼 `scroll-mt` 로 비켜 서고, lg 이상에서 쓸 것 패널도 같은 값만큼 비켜 붙는다 — 안 그러면 카드를 눌러 도착한 자리가 줄 밑에 깔린다. KPI 줄은 보고서 화면(내 보고서, 그리고 `?op` 로 연 남의 보고서)에서만 보인다 — 제출 현황·관리에는 없다. 남의 보고서를 열면 역할 탭 줄에서 제출 현황이 켜져 보인다.

설계: `docs/superpowers/specs/2026-11-16-ops-weekly-report-design.md` · 계획: `docs/superpowers/plans/2026-11-16-ops-weekly-report-a1.md` · 역할 화면 설계: `docs/superpowers/specs/2026-11-19-ops-weekly-role-layout-design.md` · 계획: `docs/superpowers/plans/2026-11-19-ops-weekly-role-layout.md`

## /dashboard/tools — 도구 (admin only)

에이전트가 쓰는 **스킬 53 · 에이전트 24 · 훅 28 · 룰 7** 을 한곳에서 본다. 사이드바 'AI & 자동화 > 에이전트' 바로 아래.

목록은 DB가 아니라 레포 `.claude/` 를 훑어 만든 **커밋된 생성물**(`src/features/dev-tools/catalog.generated.ts`)이다. `npm run tools:scan` 으로 다시 만들고, `.claude/` 와 어긋나면 CI(build-check)가 잡는다. 빌드 시점 생성 + gitignore 로 두지 않는 이유는 fresh clone 에서 typecheck·test 가 깨지기 때문(`next-env.d.ts` 와 같은 문제).

**MCP·플러그인은 없다** — 둘 다 `~/.claude.json`·`~/.claude/settings.json` 에 있어 git 에 안 들어오고 Vercel 은 홈 디렉터리를 못 읽는다. 보려면 스냅샷을 올리는 경로가 따로 필요하다.

**끌 수 있는 건 스킬뿐이다.** 에이전트·훅·룰은 파일 존재가 곧 활성이라 끄려면 파일을 옮겨야 하고 그건 git 변경이다 — 그 종류에는 스위치를 안 보여준다.

토글은 **바로 적용되지 않는다.** 실제 스위치는 각 PC의 `.claude/settings.local.json` 인데 gitignore 라 Vercel 이 만질 수 없다. 웹은 `dev_tool_toggles` 에 결정만 적고, 그 PC에서 `npm run tools:apply` 가 `permissions.deny` 의 `Skill(…)` 항목만 다시 쓴다(나머지 permissions·env·hooks 는 안 건드리고, 덮어쓰기 전 `.bak` 을 남긴다). 반영 시각은 `dev_tool_applies` 에 PC별로 남아 화면이 **'아직 반영 안 된 변경 N건'** 을 띄운다 — 이게 없으면 껐다고 믿은 채로 계속 돈다. 적용 후 Claude Code 재시작 필요.

## 자동화 잡 (automations registry)

`/dashboard/automations` (admin only) + GitHub Actions cron. 등록: `src/features/automations/registry.ts` 1줄 + `jobs/{id}.ts` 1 모듈. cron 진입점은 `/api/automations/run` (Authorization: Bearer CRON_SECRET).

| Job ID | 실행 | 기능 | 이력 테이블 |
|---|---|---|---|
| `insights-collect` | 매일 08:00 (KST) | YouTube 인기 영상 수집 → 인사이트 페이지 | `insight_videos.collected_at` |
| `receivables-mail-operator` | 평일 10:00 (KST) | 운영자별 미수채권 본인 메일 알림 | `receivables_operator_mail_sends` |
| `receivables-deposit-match` | 매시간 | 미수 ↔ 입금내역 자동 매칭 (단건/N:1/N:M) + K/J열 PATCH + mismatch admin 알림 | `receivables_match_runs` (jsonb payload) |
| `team-briefing` | 매주 금 10:00 — **회사 PC Windows 작업 스케줄러** (`scripts/team-briefing/publish-local.mjs`) | 주간 브리핑 **초안 생성까지만**(스티비풍 `/r/briefing/[token]`, claude -p 스토리+근속 기념일) + 본인 Teams 채팅으로 미리보기 알림. **그룹채팅 티저는 자동화 페이지 [발행] 확정 시에만 발송**. 서버 API: `/api/team-briefing/draft·stage` (CRON_SECRET), 발행은 admin server action. registry 잡(수동 실행)도 초안 생성 — **Vercel cron 스케줄은 제거 필수** | `team_briefings`(status draft/published) + `automation_runs` |
| `ratio-audit` | 수동 실행 — [지금 실행] 조건 창(대학구분·모집구분, 기간은 접수 마감 전 고정) → 회사 PC 폴러가 수행 (cron 미등록) | **TEST 서버** 경쟁률 세팅(스케줄·안내 문구·접수일정)을 대조해 오설정을 담당 운영자 Teams 개인 채팅으로 알립니다. 자동화 페이지 [실행]은 `ratio_audit_requests`에 pending만 적재하고, 회사 PC 폴러(`scripts/moa-ratio/poll-local.ps1`)가 5분 내 claim해 `audit.py`를 실행. 대상은 고른 조건 × 접수 마감 전(closing_services.write_end_at ≥ 지금) | `ratio_audit_requests` + `ratio_audit_runs` (kind=schedule) |
| `ratio-page-check` | 수동 실행 — [지금 실행] 조건 창(대학구분·모집구분, 기간은 접수 마감 전 고정) → 같은 폴러가 수행 (cron 미등록) | **REAL 서버** 경쟁률 HTML 링크 상태(404 등)를 점검해 담당 운영자 개인 채팅으로 알립니다. 대상은 세팅 점검과 같은 조건 창으로 고른다(접수 마감 전) | `ratio_audit_requests` + `ratio_audit_runs` (kind=page) |
| `automation-digest` | 매일 11:00 (cron-job.org) | 그날 전체 잡의 실행 결과 + **미실행 감지**를 본인 Teams 노트 채팅으로 보고 | `automation_runs` |
| `sms-sender-request-notify` | 5분마다 (cron-job.org) | Teams 목록 'SMS 발신번호 사전등록 신청'의 새 행 → 담당 매니저, '완료' 전환 → 신청자에게 메일([내부관리자]) + 제출 서류 폴더 새 파일·교체 → 담당 매니저 묶음 메일(본인 업로드 제외). 처음 실행은 적재만 | `sms_sender_request_notices` · `sms_sender_doc_upload_notices` |
| `sms-status-refresh` | 수동 — 내부관리자 '현황 최신화' 버튼 또는 자동화 페이지, 회사 PC 폴러(`scripts/sms-status-refresh/poll-local.ps1`) | Moa(원서접수)·PIMS 모니터링 발신번호 목록 수집 → Teams 저장 → 현황 파일 06·07 갱신(검사 통과 시 If-Match 업로드). +PR-3a: 세종 메일 발번 리스트 첨부를 세종 등록 리스트 폴더에 자동 저장(단계 mail → moa → pims → workbook, env SMS_STATUS_MAILBOX_UPN·SMS_STATUS_SEJONG_CONTACT_FOLDER) +PR-3b: 숨김 시트(_학교·_서류·_번호)·01~03 보기·00. 요약을 사람 칸 보존하며 갱신, 손댄 칸은 _수정 기록 | `sms_status_refresh_requests` + `automation_runs` |
| `manual-review-reminder` | 매일 10:00 호출 (cron-job.org) — **3월·8월 영업일만 발송**, 다른 날은 스킵 | `2. 매뉴얼 대장` 중 연간 일정 '진행 중' 업무의 매뉴얼을 담당자 본인 메일함→본인에게 반기 1회(8월=4~9월, 3월=10~3월) + 관리자 요약 반기 1회(담당자 미확인·파일 연결 안 됨). 실패분만 그 달 영업일마다 재시도. env `SHAREPOINT_MANUAL_LEDGER_ITEM_ID`·`MANUAL_EDIT_ADMIN_EMAILS`. 시트는 번호를 뗀 이름으로 찾는다(번호가 밀려 404 — 2026-11-10 실측) | `manual_review_reminders` |
| `ops-weekly-request` | 매주 수 10:00 (cron-job.org) | 주간업무보고 작성 요청 메일 — 작성 대상 전원, 본인 메일함→본인 (+`OPS_WEEKLY_TEAMS_CHAT_ID` 그룹채팅) | `ops_weekly_notices` + `automation_runs` |
| `ops-weekly-remind` | 매주 목 12:00·17:00 (cron-job.org) | 주간업무보고 미제출자 독촉 메일. 17:00 뒤는 당번이 제출 현황에서 수동 | `ops_weekly_notices` + `automation_runs` |
| `ops-weekly-dev-status` | 매주 수 09:30 — 회사 PC 작업 스케줄러(`scripts/moa-dev-status/run-local.ps1`) | Moa 작업진행현황의 테스트 오픈 칸 → 시작 전 서비스의 개발/테스트 구분(주간보고 원서접수 탭) | `ops_weekly_dev_status` + `automation_runs` |

**localOnly 라 화면 토글이 없으니 `automation_settings` 행을 SQL 로 켜야 일일 보고가 미실행을 잡는다**(같은 구멍이 `ai-tips-collect` 에도 있다 — 언급만).

`sms-sender-request-notify` 필요 env: `SHAREPOINT_SMS_REQUEST_SITE_ID` / `SHAREPOINT_SMS_REQUEST_LIST_ID` / `SMS_SENDER_REQUEST_MANAGER_EMAIL` (업로드 알림은 `SHAREPOINT_DRIVE_ID` 도).

`sms-sender-request-notify` 에서 `failed` 로 굳은 알림 재발송은 그 행의 `{new|done}_state='pending', {new|done}_attempts=0` 으로 되돌린다(화면 없음). 업로드 알림의 failed 는 `state='pending', attempts=0`.

`MAIL_DRY_RUN` / `MAIL_MATCH_DRY_RUN` = `true` 시 외부 호출 없이 이력만 적재. 운영 전환 시 false.

## 자동화 실행 보고 (Teams)

자동화 결과는 **두 경로**로 본인 Teams 노트 채팅(`48:notes`)에 온다. 발신자는 경쟁률 점검·팀 뉴스레터와 같은 계정(`TEAMS_AUTOMATION_SENDER` → `TEAMS_BRIEFING_SENDER` → 기본값).

- **실패 즉시** — `recordAutomationRun`이 기록 직후 판정. **직전 실행도 실패면 다시 보내지 않는다**(`failure-notify.ts`) — 입금 매칭이 매시간이라 이 억제가 없으면 장애 하루에 24통이 온다. 지속 장애는 일일 보고가 매일 상기시킨다
- **일일 보고** — `automation-digest` 잡이 11:00에 전체 잡을 훑는다. 실패 이벤트가 없는 **미실행**(cron 등록 누락·회사 PC 꺼짐)까지 잡는 게 목적

미실행 판정은 `AutomationJob.cadence`(`hourly|weekday|daily|weekly|monthly|manual`)별 임계로만 본다 — `scheduleInfo`는 사람이 읽는 문장이라 기계 판정에 못 쓰고, 예정 시각 대비 판정은 격주 게이트·공휴일 때문에 오탐이 잦다. `weekday` 임계가 96h인 건 금→월 공백(72h)을 넘겨야 해서다.

회사 PC 잡은 서버가 실행 결과를 알 길이 그 잡의 보고 endpoint뿐이라, 거기서도 `recordAutomationRun`을 호출해야 두 경로에 잡힌다(`/api/closing/run-log`가 그렇게 한다).

`AUTOMATION_REPORT_DRY_RUN=true` 시 발송 없이 판정만.

경쟁률 점검은 **두 잡으로 나뉜다** — 세팅 점검(TEST, 스케줄·문구 대조 + claude 판정)과 페이지 점검(REAL, HTML 링크 상태). 같은 큐(`ratio_audit_requests.kind`)를 쓰고 폴러가 `RATIO_AUDIT_KIND`로 `audit.py` 동작을 고른다. 둘 다 Moa 로그인을 타므로 **동시 실행은 막는다**(pending/running 1건 정책, kind 무관). 필요 env: `RATIO_AUDIT_DRY_RUN`/`TEAMS_RATIO_AUDIT_SENDER`. 상세: `docs/superpowers/specs/2026-08-02-moa-ratio-setting-audit-design.md`

**[지금 실행]은 바로 적재하지 않고 조건 창을 띄운다** — 대학구분(4년제 / 2년제=`2년제`·`전문대`)·모집구분(수시=정확히 `수시`, 정시=`정시`로 시작하는 값 전부)을 각각 하나 이상 골라야 실행되고, 기간은 접수 마감 전으로 고정이다. 조건은 요청 행(`ratio_audit_requests.filters`)에만 적고 폴러는 **요청 id 만** 넘긴다 — 대상은 서버(`/api/ratio-audit/targets?requestId=`)가 고른다(PS 5.1 이 한글 조건을 깨뜨리지 않게). Moa 목록 시작일 필터(올해 9월 1일)는 없앴다 — 1~2월에 12월 시작 정시를 빼던 결함. 대상이 0건이면 적재하지 않는다(Moa 인증 문자 없음). 관리자 메시지 머리와 실행 로그 끝에 `조건: … — 대상 N건` 이 붙는다. 두 잡의 `run()` 은 적재하지 않는다(조건 없는 요청 금지). 그 거절은 실패가 아니라 **스킵**(`skipped: true`)으로 기록한다 — 실패로 남기면 첫 실패 Teams 알림이 오발되고 그 뒤 진짜 실패 알림이 '직전도 실패'로 억제된다. 설계: `docs/superpowers/specs/2026-11-10-ratio-audit-run-filters-design.md`

**예외**(`ratio_audit_exceptions`): '설정은 다르지만 합의된 정상'을 발송에서 뺀다(연세대 서울 수시 1차 — 접수 마감 17시, 마감 후 18시 공개는 내부 수동 진행 합의). `(service_id, seq)` 단위이며 seq null이면 전 차수. 판정 결과(payload)에는 그대로 남기고 **발송에서만** 제외하고, 관리자 메시지에 '예외 N건 제외'로 드러낸다. 등록은 DB 직접(관리 화면 없음).

메시지 하단에는 공통 안내(자동 발송 고지)를 인용 블록으로 붙인다. **Teams 채팅 본문의 이미지는 인라인 배치가 불가능하다** — `hostedContents`로 올리면 렌더는 되지만 width/height를 무시하고 블록으로 떨어진다(96/40/28px × 문장중간·인용블록·문단맨앞 전부 라이브 확인). 이미지가 꼭 필요하면 Teams 사용자 지정 이모지 등록이 별도 경로.

발송(`features/ratio-audit/dispatch.ts`): 이상 건을 담당자별로 묶어 **1:1 채팅**(`ensureOneOnOneChat` — Graph `POST /chats`, 기존 채팅 있으면 그대로 재사용)으로 본인 담당분만 보낸다. 이름→메일은 `operators.name` 대조. 담당 미상·미매칭·발송 실패·링크오류·건너뜀은 관리자 채팅으로 취합 — 기본 `48:notes`(발신자 본인 노트 채팅, self 채팅은 Graph로 생성 불가), `TEAMS_RATIO_AUDIT_ADMIN_CHAT_ID`로 덮어쓸 수 있다.

GAS 미수채권 자동화는 4-PR 시리즈로 OPS-Console로 이전 완료 — 폐기 가이드: `docs/gas-receivables-decommission.md`.

## Moa 로그인 SMS 인증번호 우편함

Moa 자동화(마감 스크랩·경쟁률 점검·정산 탐색·현황 최신화·주간보고 개발 구분 수집)의 2FA 인증번호는 **폰(Tasker) → `/api/sms-codes/inbound` → Supabase `sms_codes` → 스크래퍼 `/api/sms-codes/consume`** 로 흐른다. make 웹훅은 **폴백으로만** 남는다 — 무료 크레딧이 소진되면 `Queue is full` 로 Moa 자동화 전체가 섰다(2026-09-03).

- **문자 본문은 저장하지 않는다.** 서버가 `인증번호` **바로 뒤**의 `[숫자]` 만 뽑아 넣는다(앞의 `[2026]`·스팸 `[9999]` 차단). 발신번호(`X-Sms-Sender`)가 `SMS_INGEST_SENDERS` 에 없으면 2xx 로 조용히 버린다 — 운영자 폰 번호만 알면 비밀키 없이 가짜 코드를 넣을 수 있었다. 폰 키 `SMS_INGEST_SECRET`(32자 이상)은 `CRON_SECRET` 과 **분리** — 폰을 잃으면 그 키만 간다.
- **로그인 점유(리스)** `sms_code_lease` 한 줄(TTL 180초). 스크래퍼는 제출 전에 `reset`(비우기+점유), 제출 후 `pop`(꺼내며 삭제·반납). **폴링은 TTL−30초(150초)에서 잘린다**(`sms_inbox.POLL_CAP_SEC`) — 리스 시계가 `reset`에서 시작하고 로그인 응답 대기가 끼어들어, env 값(이 PC는 180)대로 끝까지 기다리면 마지막 구간은 리스 없이 `pop` 한다. `audit.py`의 수동 코드 경로(`MANUAL_CODE_FILE`)도 `reset`으로 점유만 잡는다 — 사람이 받아 적어도 문자는 우편함에 들어간다. 다른 소비자가 점유 중이면 409 — **폴백하지 않고 중단한다.** 폴백하면 SMS 두 통이 한 폰에 겹쳐 서로의 코드를 가져가고, 틀린 코드 제출은 캡차 잠금으로 자동화 전체를 세운다. 비점유자의 `pop` 도 409(0행이면 '아직 안 왔다'와 구분이 안 된다).
- 소스는 **제출 전에 하나** 고른다(`scrape.prepare_sms_source`): 우편함이 살아 있으면 make GET **0회**, 장애(`InboxUnavailable`)일 때만 make `pick_baseline`. 고른 뒤에는 그 소스만 본다(`await_sms_code`). run-log 에 `(SMS: 우편함|make)` 가 남아 **조용한 폴백이 일일 보고에 드러난다** — 이게 없으면 크레딧이 다시 타는데 아무도 모른다.
- 소비자 이름은 `closing` / `ratio-audit` / `settlement-discover` / `sms-status-refresh` / `ops-weekly-dev-status` 다섯뿐(`features/sms-codes/schemas.ts` zod enum ↔ python env `sms_consumer`). 오타는 400 — 리스가 이름으로 갈리므로 오타 하나가 점유를 무력화한다.
- **실호출에서만 드러난 것 둘**: Supabase PostgREST 경로는 `safeupdate` 가 켜져 있어 plpgsql 안의 WHERE 없는 DELETE 를 `21000` 으로 거부한다(SQL Editor·Docker 는 통과) → 전체 삭제는 `where true`, `rpc.test.ts` 가 마이그레이션 원문을 대조한다. `vercel env add` 를 stdin 으로 넣으면 끝 줄바꿈이 값에 저장돼 전부 401 — 줄바꿈 없이 넣고 `env pull` 로 대조, 값 변경은 redeploy 가 있어야 반영된다.
- Tasker 프로필: Received Text(Sender = Moa 발신번호, Content `*인증번호*`) → HTTP POST `text/plain` **원문 그대로**(JSON 조립 금지 — 따옴표·줄바꿈에 깨진다) + `X-Sms-Sender:%SMSRF`. **make 프로필은 지우지 않는다**(폴백).

설계: `docs/superpowers/specs/2026-09-11-sms-code-inbox-design.md`

## 어시스턴트 (우하단 채팅 런처)

메뉴가 아니라 **화면에 고정된 채팅 아이콘** → 표준 `InspectorPanel`이 열린다 (`_components/assistant-launcher/`).

**Teams·SharePoint 파일도 지식망에 넣는다** — 지식망 화면 '초안 만들기' 탭에 링크를 붙여넣으면 같은 큐로 간다. 새 파이프라인이 아니라 `read_file` 도구 하나를 붙인 것이다: 서버가 Graph 로 **PDF 변환**(`/content?format=pdf`)해 짧게 사는 주소를 주고, 폴러가 내려받아 Read 한다(우편물 판독과 같은 구조). Word·PPT·Excel 이 한 형식으로 모인다. **원본이 이미 PDF 면 변환을 건너뛴다** — 변환 서비스는 PDF 를 입력으로 안 받는데 거절이 302 뒤에 온다(주소는 멀쩡히 주고 열면 406 `InputFormatNotSupported`), 그래서 서버는 성공으로 보이고 폴러에서 '내려받기 406' 으로 죽었다. 재료는 셋이다 — **링크**(이미 올라간 것) · **파일 올리기**(내 PC 의 것) · **직접 입력**(메일 본문처럼 파일이 아예 없는 것). 올린 파일은 **볼트 밑 `첨부/`** 에 두고 그 주소를 링크처럼 넘긴다 — 읽는 경로를 두 벌로 만들지 않는다(4MB 를 넘으므로 업로드 세션으로 올린다). 폴더 env 를 새로 두지 않은 건 **사람이 안 넣은 채로 기능이 죽기 때문**이고, 볼트 위치는 인덱서가 이미 안다. `첨부` 는 인덱서 SKIP_DIRS 에 있다. 직접 입력은 `read_file` 을 안 거친다.

**답은 그 자리로 돌아온다** — 진행 단계가 흐르고, 끝나면 답이 뜨고, 되물으면 거기서 답해 이어간다. 탭이 URL 이라 다른 탭에 다녀오면 화면이 죽으므로, 돌아오면 도는 중이던 요청을 이어받는다(`running-draft.ts`, `page_context` 가 표식이라 세 칸이 같은 값을 써야 한다). 편도로 뒀더니 에이전트가 33쪽 취업규칙에 '연도별 값을 넣을까요, 어느 칸에 넣을까요'를 되물었고 그 말이 아무도 안 보는 행에 갇혀 초안 없이 끝났다(2026-08-25). 되묻기는 좋은 질문이라 막을 게 아니라 답할 자리를 준다. 폴링은 어시스턴트 창과 같은 `features/assistant/poll-request.ts` 를 쓴다. 결과는 `제안/` 초안이고 본 위치로는 사람이 옮긴다 — **'검토 대기' 탭에서 문서를 열면 `지식망 옮기기`**(서버가 Graph 로 이동, 폴러 불필요) 또는 채팅의 `promote_doc`. 분류는 초안이 선언한 것을 그대로 쓴다 — 화면에서 고르게 하면 frontmatter 와 폴더가 어긋나 `미분류` 로 떨어진다. 링크 해석은 Graph `/shares/{token}` 에 맡긴다 — 채널·채팅·공유 링크가 모양이 제각각이라 직접 파싱하면 새 형태마다 깨진다.

**갈래는 하나다** — **회사 PC**의 구독(Agent SDK)이 볼트 마크다운을 **직접 Read**하고 운영 데이터는 도구로 조회한다. 30~40초 걸린다.

빠른 답변(Gemini)이 있었으나 걷어냈다(2026-08-19). 백업이 아니었기 때문이다 — **볼트는 회사 PC의 파일이라 Vercel에서 못 읽는다.** 모델을 무엇으로 바꿔도 마찬가지고, 그쪽은 Supabase 인덱스 발췌만 봤다. 같은 질문에 다른 답이 나오는 별개 기능이었고 이력을 안 남겨 쓰였는지조차 알 수 없었다.

**사내 Teams 봇도 같은 큐를 쓴다** — `/api/assistant/bot`(CRON_SECRET + 요청자 UPN). 봇에 도구를 따로 붙이지 않는 이유는 볼트가 회사 PC의 파일이라 봇이 어디에 있든 못 읽기 때문이다. 도구만 빌려주면 같은 질문에 웹과 다른 답을 내는 두 번째 뇌가 된다 — 빠른 답변을 걷어낸 이유가 그것이다. 요청자는 `operators.email` 에 있어야 받는다(비밀키 하나로 사칭 불가).

회사 PC가 안 가져가도 **화면은 폴링을 멈추지 않는다.** 15초가 지나면 "에이전트를 계속 부르는 중 — 아직 응답이 없는 것 같아요"로 알리고 3분까지 기다린다. 예전엔 여기서 끊었는데, claim이 27초 걸린 요청의 답이 통째로 사라진 적이 있다.

- **큐**: `assistant_requests` (본인 것만 RLS). 웹 창구 `/api/assistant/claude`(세션) ↔ 폴러 창구 `/api/assistant/claude/claim`(CRON_SECRET)
- **폴러**: `scripts/assistant/serve-local.mjs` — 상주(2초 폴링). 셋업·문제해결은 `docs/assistant-poller-setup.md`
- **판단은 전부 서버에** — 프롬프트 조립·근거 추출이 `features/assistant/claude-prompt.ts`에 있어 프롬프트를 고칠 때 회사 PC를 안 만진다
- **도구**: `/api/assistant/tools/*` (CRON_SECRET). 현재 일정 조회 1개. 볼트에 없는 운영 데이터는 문서가 아니라 도구로 답한다
- **격리 필수**: `strictMcpConfig`+`mcpServers`+`settingSources:[]` 없이는 그 PC의 MCP(메일·Teams·노션)에 에이전트가 닿는다. 볼트는 전원이 쓰는 파일이라 문서 한 줄이 그 경로를 연다

## 운영 자동 기록 (worklog)

- **PageActivityLogger** (client) — `DashboardShell`에 mount, 페이지 진입/이탈을 `/api/worklog/log`로 POST (DEBUG/nav/enter|leave)
- **logActivity 서버 호출** — handover/contracts/contacts/services/incidents/onboarding-checklist actions에서 INFO 레벨 적재
- 사이드바: '분석 · AI > 분석 & 보고 > 업무 활동 로그' (slug `worklog`)
- 테이블 RLS: read all (운영부 공개) / insert는 service_role (server only)

## /dashboard/ai-tips — 등록된 TIP · TIP 후보 (탭 둘)

주 1회 수집 잡(`ai-tips-collect`)이 GitHub 리포를 후보로 쌓고, 운영자가 후보 탭에서 등록하거나 숨긴다.

**숨김은 되돌릴 수 있어야 한다.** 수집기가 `hidden` 리포를 재수집 제외 목록에 넣기 때문에(`scripts/ai-tips/collect-lib.mjs` `pickNewRepos`), 되돌리기가 없으면 잘못 누른 숨김이 곧 영구 삭제다. 그래서 숨김 칸이 화면에 있고 인스펙터에 `되돌리기`가 있으며, 숨김 버튼 옆에 되돌릴 수 있다고 적는다.

**언어·최근 업데이트는 `ai_tip_candidates` 에 없다.** 칸을 만들어 `-` 로 채우면 값이 있는데 비어 보이는 것과 구분이 안 된다. **별은 수집 당시 스냅샷**이라 재수집으로 갱신되지 않아, 숫자 옆에 '수집 시점 값'을 함께 적는다.

**상태 칩(검토 대기/숨김/등록됨)은 서버 `?scope` 파라미터**다. 공용 `ScopeChips` 는 `?mine` 2치 토글로 하드코딩돼 열 곳 넘게 쓰므로 3치를 밀어 넣지 않았다(`CandidateScopeChips`). 기본은 검토 대기이고 기본으로 돌아갈 땐 `scope` 를 지운다. 칩(클라이언트)과 목록(서버)은 `features/ai-tip-candidates/scope.ts` 한 함수로 같은 판정을 쓴다.

후보는 **페이지가 한 번만 읽어** 섹션에 넘긴다 — 섹션이 따로 읽으면 헤더 건수와 목록이 다른 시점을 보게 된다. 권한 가드는 인스펙터 View 가 직접 한다(`ListPattern` 의 `readOnly` 는 편집 모드만 막는다).

## /dashboard/my-todo — services 기반 planner

- **좌측 (read-only)**: `services.write_start_at` D-60 이내, `operator_email = me OR developer_email = me`. 우선순위 자동(D-7=높음/D-30=중간/그 외=낮음)
- **우측 인스펙터 (sticky)**: `todos` 누적. 체크박스 → `toggleTodoDone` server action
- **link**: `todos.source_service_id` (FK services.id, on delete set null). 완료 시 좌측 row 음영 + 취소선
- **인터랙션**: HTML5 native drag(왼쪽 row → 인스펙터) + `+ 담기` 버튼 + 더블클릭

## /dashboard/settings — admin 시스템 운영

- **권한**: admin only (`me.permission !== 'admin'` → `/dashboard` redirect)
- **5 섹션**: 메일 설정 / 외부 연동 / 빌드 정보 / 배포 정보 / DB 정보
- **env 스냅샷** (`_env.ts`): MAIL_* / SHAREPOINT_* / AZURE_AD_* / NEXT_PUBLIC_VERCEL_* / NODE_ENV. 시크릿(SERVICE_ROLE_KEY/CLIENT_SECRET)은 boolean만 노출, 일반 값은 head+tail preview
- **DB 스냅샷** (`_db.ts` server-only + `_db-shared.ts` client-safe): 14 핵심 테이블 head count 병렬 fetch
- **server-only 분리**: client component(`SettingsClient`)가 import하는 type/format은 `_db-shared.ts`에 분리 (Next "use client" 빌드 가드 회피)

## Rules

프로젝트 규칙은 `.claude/rules/`에 분리 관리:

- `conventions.md` — 설계 선행 원칙, 코드 스타일, Server Action 패턴
- `git.md` — Conventional Commits, HARD-GATE 설계 등급, Git Worktree
- `donts.md` — 금지 사항, 완료 기준, 합리화 방지 표
- `tdd.md` — TDD Iron Law (RED-GREEN-REFACTOR 강제)
- `debugging.md` — 4단계 체계적 디버깅 프로세스
- `design.md` — 디자인 토큰, 색상 규칙, 공통 컴포넌트

## Learning System

코드 수정 시 메트릭이 자동 수집되고, 학습 내용이 `.claude/memory/`에 축적된다:

- 새 세션 시작 시 `.claude/memory/patterns.md`를 읽어 이전 학습 활용
- `/learn save pattern` — 발견한 코드 패턴 저장
- `/learn save error` — 해결한 에러 패턴 저장
- `/metrics` — 빌드 성공률, 에러 빈도 대시보드
- `/retrospective` — 종합 회고 분석 실행
