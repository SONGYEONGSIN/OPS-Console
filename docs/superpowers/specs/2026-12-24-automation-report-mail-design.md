# 자동화 보고 Teams → 메일 전환 설계 (2026-12-24)

## 목표

지금 본인 Teams 노트 채팅으로 오는 자동화 알림 다섯 가지를 **본인 메일**로 받는다. 본문은 jinhak-inspect 요약 메일 꼴(인라인 스타일 HTML)을 그대로 따른다. 담는 정보는 지금과 같다 — 빼거나 더하지 않는다.

사용자 승인: 2026-12-24(범위·가정 "네").

## 범위

메일로 바꾸는 것(다섯):

| # | 메시지 | 진입점 |
|---|---|---|
| ① | 자동화 실패 즉시 알림 | `features/automations/run-recorder.ts` → `failure-notify.ts` |
| ② | 자동화 일일 보고(11:00) | `jobs/automation-digest.ts` + `digest.ts` · `digest-pollers.ts` |
| ③ | 배정 제안 결과 | `app/api/assignments/propose-request/route.ts` → `features/assignments/proposal/report.ts` |
| ④ | 경쟁률(스케줄·페이지) 점검 관리자 요약 | `features/ratio-audit/dispatch.ts` 관리자 발송 · `summary.ts` |
| ⑤ | 주간 브리핑 초안 알림 | `jobs/team-briefing.ts` `stageBriefingDraft` |

안 바꾸는 것(다른 사람에게 가는 Teams): ratio-audit 담당자 1:1(`ensureOneOnOneChat`·`buildOperator*Html`), team-briefing 그룹 티저(`publishStagedDraft`), `notice-teams-share`, `weekly-report`, `ops-weekly/notify/deliver`(`reportSender` 만 import), `teams-bot/deliver`.

## 확정 가정

- Teams 로는 더 보내지 않는다(메일과 병행하지 않는다).
- 보내는 사람 = 받는 사람 = `reportSender()`(TEAMS_AUTOMATION_SENDER → TEAMS_BRIEFING_SENDER → ys1114@jinhakapply.com). 앱 권한 Graph sendMail, **보낸편지함에 남기지 않는다**(`saveToSentItems:false`). 새 Vercel env 없음 — env 이름의 `TEAMS_` 는 옛 이름 그대로 둔다.
- 보내는 때·억제 규칙은 그대로: 실패 알림의 '직전도 실패면 다시 안 보냄', 일일 보고 11:00, `AUTOMATION_REPORT_DRY_RUN=true` 면 발송 없이 판정만, **발송 실패가 예외를 올리지 않음**(관측용 — 잡 결과를 뒤집지 않는다).
- 메일 고정 글(화면에 나오는 한국어 문자열 상수)은 메시지마다 렌더러 파일 맨 위 `*_COPY` 상수 하나에 모은다 — 구현 뒤 humanize-korean 윤문을 거친다. 테스트는 COPY 를 import 해 단언한다(윤문으로 문구가 바뀌어도 테스트가 안 깨지게).

## 결정 (구현 전 확정)

- **D1** 경쟁률 관리자 요약은 스케줄·페이지 두 kind 모두 메일로 옮긴다(같은 발송 함수를 쓴다).
- **D2** 초안 알림은 `TEAMS_BRIEFING_DRAFT_CHAT_ID` 조건 없이 늘 메일로 보낸다. 근거: 운영 실행 기록(2026-11-13~12-18)에 `· 본인 Teams 알림 미설정` 꼬리가 없다 — 운영에서 이미 늘 보내고 있었다(로컬 값도 `48:notes`). 새 알림이 생기는 것이 아니다.
- **D3** 실패 알림의 `⚠` 는 뺀다 — jinhak 꼴에 없는 장식이고, 정보는 '실패' 라는 글자에 있다.
- **D4** `AUTOMATION_REPORT_DRY_RUN` 이 다섯 모두를 막는다(운영 값은 비어 있음 — 다섯 다 보내고 있었다).
- 안 쓰게 되는 env — 운영(Vercel production) 값 확인(2026-12-24): `TEAMS_AUTOMATION_CHAT_ID` 없음(기본 `48:notes`), `TEAMS_RATIO_AUDIT_ADMIN_CHAT_ID` 없음(기본 `48:notes`), `TEAMS_BRIEFING_DRAFT_CHAT_ID` = `48:notes`. 보내는 계정 env(`TEAMS_AUTOMATION_SENDER`·`TEAMS_BRIEFING_SENDER`·`TEAMS_RATIO_AUDIT_SENDER`) 모두 없음 → `reportSender()` = ys1114@jinhakapply.com. `AUTOMATION_REPORT_DRY_RUN` 없음. **다섯 알림 모두 지금도 본인 노트 채팅 한 곳으로 가고 있다** — 메일로 바꿔도 받는 사람이 같고, 그룹 채팅에서 받던 사람은 없다. 배포 뒤 `TEAMS_BRIEFING_DRAFT_CHAT_ID` 는 Vercel 에서 지운다(사용자 작업).

## 구조

`src/features/automations/report-mail/` — 다섯 호출자가 모두 '자동화 보고'이고 ratio·assignments 가 이미 `features/automations/report-send` 를 import 한다. `src/lib/mail` 은 전사 메일 표준(로고·서명)처럼 읽혀 이 꼴과 다르다 — 세 번째 사용처가 생기면 그때 lib 로 올린다.

```ts
type KvRow = { label: string; values: string[] }        // 값 한 줄에 사실 하나. "\t" 로 시작하면 13px 「·」 들인 줄
type ReportSection = { title: string; why?: string; lines?: string[]; rows?: KvRow[] }
type ReportMailInput = {
  subject: string;            // 접두 없이 — layout 이 `[운영부 상황실] ` 을 붙인다
  preheader: string;
  kind: string;               // 작은 줄 "운영부 상황실 · {kind} · {M월 D일 (요일) HH:mm}"
  title: string;              // 26px/36px 굵은 제목
  lines?: { label?: string; text: string }[];  // 15px 건수 줄(label 은 회색)
  notes?: string[];           // 13px #9a3412 안내
  action?: { href: string; label: string };    // 단추(js_mail.button 이식, VML + a)
  sections: ReportSection[];  // 빈 섹션은 넣지 않는다
};
type ReportMail = { subject: string; html: string };
renderReportMail(input: ReportMailInput, now: Date): ReportMail
sendReportMail(mail: ReportMail): Promise<ReportSendResult>   // report-send.ts — 던지지 않는다
```

- `kit.ts` — jinhak `js_mail_kit.py` + `js_mail.py` 의 `head`·`kv`·`button` 이식: 색·글꼴·`p`·`gap`·`bar`·`rule`·`head`·`kv`·`button`·`preheader`·`CSS`·`escapeHtml`(`'` 까지). 각 함수 주석에 jinhak 원본 함수명.
- `layout.ts` — `js_summary.py` 의 FRAME·hero·section·rule·footer 조립.
- 날짜는 `@/lib/kst-format` 의 `kstFormat`(CLAUDE.md — `Intl.DateTimeFormat` 직접 호출 금지).
- `sendGraphMail`(`src/lib/microsoft/sendmail.ts`)에 `saveToSentItems?: boolean`(기본 true) 옵션 하나만 추가 — 기존 호출자는 그대로.

### jinhak 에서 그대로 옮길 값

- 틀: `<!DOCTYPE html><html lang="ko">`, `meta viewport`, `color-scheme`·`supported-color-schemes` light, 웹폰트 `<link>`(Pretendard v1.3.9 jsdelivr)는 `<!--[if !mso]><!-->` 안, `<style>` 은 `K.CSS`(그림 규칙 `.hero`·`.heroc` 은 빼도 됨, 단추를 쓰면 js_mail 의 `.btn` 규칙), body `margin:0;padding:0`, 미리보기 글이 body 첫 자식, 바깥 표 100% → `td align=center padding:32px 20px` → mso 600 표 → 안쪽 표 `max-width:600px`. **배경색 없음**(메일 앱 바탕을 따른다).
- 글꼴 `Pretendard,'Malgun Gothic','맑은 고딕',Apple SD Gothic Neo,sans-serif`. `p` 의 줄 높이 = round(size×1.55), `word-break:keep-all`.
- 색: ACCENT `#006547`, TINT `#e4f0e9`, INK `#1c1b1a`, SUB `#5b5a56`, GROUND `#dedad2`(미리보기 글 색), RULE `#dddcd6`, 안내 `#9a3412`.
- 머리: 13px SUB 작은 줄 → gap 14 → h1 26px/36px 굵게 INK `letter-spacing:-0.02em` → 15px 줄들(margin 6px 0 0) → 건수 줄(회색 label + `&nbsp; ` + 값, margin 10px 0 0) → 안내 13px #9a3412(margin 12px 0 0). 머리 td `padding:0 0 24px`.
- 띠: 2px ACCENT, 칠한 칸(`bgcolor` + `background`). 머리 아래와 꼬리말 위.
- 섹션: 머리 `head()`(16px ACCENT 굵게) + why(13px SUB, margin 2px 0 0) + gap 10 + `kv()`. 첫 섹션 top 28, 이후 26, 섹션 사이 `rule`(1px RULE, 칠한 칸, `mso-line-height-rule:exactly`).
- `kv`: `table-layout:fixed`, `<colgroup><col width="136"><col></colgroup>`(LABEL_W=136 — jinhak 108 → 136, 대학명 때문, 2026-12-24), 항목 칸 14px SUB(`\t` 줄은 13px, 들임 10), 값 칸 `padding-left:12px;border-left:1px solid #dddcd6` + `word-wrap:break-word;overflow-wrap:anywhere`(jinhak 에 없음 — 휴대폰에서 긴 주소가 넘쳐서, 2026-12-24), 첫 줄 padding 0·다음 줄 12(`\t` 줄 8).
- 끝: SPACE 30px → 띠 → 꼬리말 가운데 13px SUB `<b style="color:INK">운영부 상황실</b> · {MM-dd HH:mm} 보냄`.
- 미리보기 글: `display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#dedad2;opacity:0` + `&#8199;&#65279;&#847; ` 30회.

### 바꾸는 것(다섯)

머리 이름 「요강이」→「운영부 상황실」, 그림(cid) 없음, `base_words`(MOA→기초자료) 치환 없음, 항목 칸 108 → 136(대학명 때문), 값 칸 꺾기(`word-wrap:break-word;overflow-wrap:anywhere` — 휴대폰에서 긴 주소가 넘쳐서). 제목은 `[운영부 상황실] …`. 섹션이 0개인 메일(⑤)은 머리 아래 띠 하나로 끝난다.

## 매핑

**① 실패 즉시 알림**(`renderFailureHtml` → `renderFailureMail(label, entry, now)`)

| 자리 | 새 메일 |
|---|---|
| 제목 / 미리보기 | `{잡 이름} 실패` / `{잡 이름} 실패 · {사유}` |
| 작은 줄 kind / 큰 제목 | `자동화 실패 알림` / `{잡 이름} 실패` |
| 안내 | 지금 blockquote 두 문장(자동화가 실패하면 바로 알려드려요. 같은 실패가 이어지면 처음 한 번만 보냅니다.) |
| 섹션 `실패 내용` | `사유 │ {message ‖ 사유 없음}` · `시각 │ {MM. DD. HH:mm}` |

**② 일일 보고**(`renderDigestHtml` → `renderDigestMail(states, now, pollers)`, `renderPollerSection` → 데이터를 내는 `pollerSection()`)

| 자리 | 새 메일 |
|---|---|
| 제목 | `자동화 일일 보고 — {MM. DD.}` |
| 미리보기 | `정상 n · 실패 n · 미실행 n · 건너뜀 n · 꺼짐 n` (+ 멈춘 폴러가 있으면 ` · 폴러 n개 멈춤`) |
| 큰 제목 | `실패 n건 · 미실행 n건 · 폴러 n개 멈춤`(0 인 것은 뺌 — 폴러 조회 실패(null)면 폴러 조각 없음), 셋 다 0 이면 `이상 없음` (2026-12-24 리뷰 반영) |
| 건수 줄 | (회색)`자동화` + 요약 다섯 수 |
| 안내 | 지금 blockquote 두 문장 |

섹션 순서(빈 섹션은 뺀다):

| 순서 | 섹션 | 내용 |
|---|---|---|
| 1 | `실패 n건` | `{잡} │ {HH:mm}` / `{내용}` |
| 2 | `미실행 n건` | `{잡} │ 마지막 {HH:mm ‖ —}` / `{내용}` |
| 3 | `회사 PC 폴러` | 15px 한 줄 `n개 정상 · n개 멈춤 · 판정 불가 n개` + 멈춘 것만 `{폴러} │ 멈춤` / `{detail}` / `{hint}`. 폴러 조회 실패면 섹션 없음(지금과 같음) |
| 4 | `정상 n개` | kv 없이 15px 줄, 잡 하나당 한 줄 `▪ A(2)` / `▪ B`(runCount>1 일 때만 괄호 · 2026-12-25 사용자 지시) |

건너뜀·꺼짐은 지금처럼 건수 줄에 개수만. idle 은 지금처럼 안 보인다.

**③ 배정 제안**(`proposalBatchHtml` → `proposalBatchMail(input, now)`)

| 자리 | 새 메일 |
|---|---|
| 제목 / 미리보기 | `배정 제안 {학년도}학년도` / `제안 n건 · 변경 대학 m곳 · {검산}` |
| 큰 제목 / 건수 줄 | `{학년도}학년도 배정 제안` / `제안 n건 · 변경 대학 m곳` |
| 안내 | reminder 가 있으면 먼저(연차 그룹 안내), 이어서 「아직 적용되지 않았습니다 — 제안 탭에서 승인해야 원장이 바뀝니다.」(지금 문구) |
| 단추 | 지금 링크 그대로(`제안 탭에서 보기` → 지금 href) |
| 섹션 `제안 내용` | `대상 │ {대학 · 업무 ‖ n학년도 전체}` · `검산 │ {summary}`(batchId 는 지금도 안 보임) |

**④ 경쟁률 관리자 요약**(`buildAdminRatioAuditHtml` → 새 `features/ratio-audit/admin-mail.ts`)

| 자리 | 새 메일 |
|---|---|
| 제목 | `경쟁률 스케줄 점검`(page 면 `경쟁률 페이지 점검`) — 지금 화면 이름(#1339)을 따른다 |
| 큰 제목 | `순회 s · 이상 f · 링크오류 l` |
| 건수 줄(있는 것만) | 조건 줄 · `개인 채팅 발송 n명 · 예외 n건 제외` · `건너뜀 n건` · 이상 없을 때 문장 |
| 안내 | 지금 꼬리 안내 두 문장 |

섹션(지금 HTML 순서): `판정 못 함 n건`(why·대표 사유·`외 사유 n종`) → `발송 실패 n명`(`{운영자} │ {사유}`) → `담당 미상 n건`(이상 건 `{대학} │ {서비스} · n차` / `담당 {이름}` / 내용 줄, 세팅은 첫 줄 + `\t` 나머지 최대 5줄·`외 n줄`; 링크오류 `{대학} │ {서비스}` / 담당 / `{상태} · {주소}`; 각 10건 넘으면 `외 n건`) → `링크오류 n건`(`{serviceId} │ {상태}`, 상위 10건). 지금 HTML 이 담는 사실을 하나도 빼지 않는다 — 기존 `buildAdminRatioAuditHtml` 테스트의 단언을 새 테스트로 모두 옮긴다.

**⑤ 브리핑 초안 알림**(새 `jobs/team-briefing-draft-mail.ts`)

| 자리 | 새 메일 |
|---|---|
| 제목 / 큰 제목 | `주간 브리핑 초안 #n호가 준비됐습니다` / `초안 #n호가 준비됐습니다` |
| 미리보기 / 안내 | 「확인 후 자동화 페이지에서 발행하세요.」 |
| 단추 | `미리보기 열기` → 지금 `briefingUrl(token)` |
| 섹션 | 없음 |

`stage/route.ts` 실행 문구 `· 본인 Teams 알림 미설정` 은 메일 발송 결과에 맞게 바꾼다(실패·DRY RUN 이면 그 사정).

## 태스크(테스트 먼저 — RED 확인 후 구현)

| 단계 | 태스크 | 파일 | 먼저 쓸/갱신할 테스트 |
|---|---|---|---|
| A | T1 sendmail 옵션 | `lib/microsoft/sendmail.ts` | sendmail 테스트(없으면 새로): 옵션 없음→`saveToSentItems:true`, false→false |
| A | T2 kit | 새 `report-mail/kit.ts` | `kit.test.ts`: escape(`<` `"` `'`), `p` 폰트·15px→23px, `bar` `bgcolor="#006547"` 2px, `rule` 1px `#dddcd6`, `head` 16px 초록 굵게, `kv`(fixed·`col width="136"`·`border-left`·padding 0/12·`\t` 13px·값 escape), `preheader` 숨김, `button` VML 과 a 같은 href |
| A | T3 layout | 새 `report-mail/layout.ts` | `layout.test.ts`(fake timers 2026-12-24 11:00 KST): 제목 접두, DOCTYPE·lang·color-scheme·non-mso 웹폰트·`max-width:600px`·mso 600, 미리보기 body 첫 자식, 작은 줄 날짜(kstFormat 출력으로 단언), 섹션 사이 선·빈 섹션 생략·섹션 0개면 띠 하나, 꼬리말, `<img`·`cid:`·`요강이`·`기초자료`·배경색 없음 |
| A | T4 `sendReportMail` | `report-send.ts` | `report-send.test.ts`: 보낸=받는=`reportSender()`, `saveToSentItems:false`, DRY RUN 이면 미호출 `{sent:false,dryRun:true}`, `ok:false`→`{sent:false,error}`, reject 돼도 안 던짐. 기존 Teams 케이스는 T11 까지 둔다 |
| B | T5 실패 알림 | `failure-notify.ts`, `run-recorder.ts` | `failure-notify.test.ts` 렌더 describe → `renderFailureMail`; `run-recorder-notify.test.ts` mock 을 `sendReportMail` 로, `mock.calls[0][0]` → `.html`/`.subject` |
| B | T6 폴러 섹션 데이터 | `digest-pollers.ts`(옛 함수는 T7b 까지 둠) | 멈춘 것만 kv, 판정 불가는 개수만, 빈 배열이면 null |
| B | T7a 일일 보고 렌더 | `digest.ts`(옛 함수는 T7b 까지 둠) | 섹션 순서 1→4, 문제 없으면 '이상 없음'·1·2 섹션 없음, 건너뜀·꺼짐 개수만, `(n)` 조건, `<img` 없음 |
| B | T7b 일일 보고 교체 | `jobs/automation-digest.ts` + 옛 `renderDigestHtml`·`renderPollerSection`·escape 사본 삭제 | `automation-digest.test.ts` `.html`·mock 이름, `@/features/system-status/queries` mock 으로 폴러 섹션까지; `digest.test`·`digest-pollers.test` 옛 케이스 삭제 |
| C | T8 배정 제안 | `assignments/proposal/report.ts`, `propose-request/route.ts` | `proposal/report.test.ts` 케이스를 `proposalBatchMail().html` 로 + 제목 1개; `route.test.ts` 에 report-send mock 추가(**지금은 mock 이 없어 실발송 경로를 탄다**) — 성공 1회 발송·실패 경로 미발송 |
| C | T9a 경쟁률 관리자 렌더 | 새 `ratio-audit/admin-mail.ts`, `summary.ts` 는 export 만 | `admin-mail.test.ts`: 기존 `buildAdminRatioAuditHtml` 단언의 사실을 모두 옮기고 섹션 순서·page 제목 추가 |
| C | T9b 경쟁률 발송 교체 | `ratio-audit/dispatch.ts`, `summary.ts`(옛 함수 삭제) | `dispatch.test.ts`: report-send mock, 관리자 chatId 단언 → `sendReportMail` 단언, `targets` 기대값에서 관리자 채팅 제거, 관리자 채팅 env 설정 줄 삭제, `adminNotified:false` 케이스는 mock 이 `{sent:false}`; 담당자 1:1 단언은 무변경 |
| C | T10a 초안 알림 렌더 | 새 `jobs/team-briefing-draft-mail.ts` | 제목 #n호, 단추 href, 안내 문장 |
| C | T10b 초안 알림 교체 | `jobs/team-briefing.ts`, `app/api/team-briefing/stage/route.ts` | `team-briefing.test.ts`: report-send mock, 초안 알림 → '본인 메일로 `/r/briefing/` 링크', `{sent:false}` 면 notified:false·초안 유지, Teams 미호출 단언 유지(env stub 줄만 삭제), 발신자 기본값 케이스 삭제(report-send.test 가 맡는다); `routes.test.ts` 문구 단언 확인 |
| D | T11 정리 | `report-send.ts` | `sendAutomationReport`·`reportChatId`·`CHAT_DEFAULT`·Teams import 삭제(`reportSender` 는 ops-weekly 가 써서 유지), 머리 주석 갱신; `report-send.test.ts` Teams 케이스·`TEAMS_AUTOMATION_CHAT_ID` 삭제 → `sendAutomationReport\|reportChatId` grep 0건 |
| D | T12 CLAUDE.md | `CLAUDE.md` | 아래 절 |
| D | T13 검증 | — | 아래 절 |

같은 파일을 두 태스크가 만지는 쌍(report-send T4·T11, digest-pollers T6·T7b, summary T9a·T9b)은 한 에이전트가 순서대로 한다. 단계 B 와 C 는 파일이 겹치지 않아 동시에 진행할 수 있다(단계 A 가 끝난 뒤).

**새 테스트는 실제 발송을 막는다** — `@/lib/microsoft/sendmail` 또는 `@/features/automations/report-send` 를 mock.

## CLAUDE.md 고칠 곳

- 자동화 표 `team-briefing` 행: 「본인 Teams 채팅으로 미리보기 알림」 → 「본인 메일로 미리보기 알림」.
- 자동화 표 `automation-digest` 행: 「본인 Teams 노트 채팅으로 보고」 → 「본인 메일로 보고」.
- `## 자동화 실행 보고 (Teams)` → `(메일)`, 첫 문단: 두 경로 모두 본인 메일함으로 온다 · 보내는 사람=받는 사람=`reportSender()`(env 이름은 옛 `TEAMS_` 그대로) · 앱 권한 sendMail·보낸편지함에 안 남김 · 꼴은 jinhak 요약 메일, 틀은 `features/automations/report-mail/` · 배정 제안·경쟁률 관리자 요약·초안 알림도 같은 틀.
- `AUTOMATION_REPORT_DRY_RUN` 줄: 관리자 요약·초안 알림도 막는다.
- 경쟁률 단락의 '관리자 채팅으로 취합 — 기본 `48:notes` …, `TEAMS_RATIO_AUDIT_ADMIN_CHAT_ID` 로 덮어쓸 수 있다' → 관리자 요약 메일로 취합, 그 env 는 안 쓴다.
- '메시지 하단에는 공통 안내를 인용 블록으로… Teams 이미지…' 단락 앞에 「담당자 1:1 Teams 메시지는」 을 붙여 범위를 좁힌다.
- 운영 메일 절 '발신자: 로그인한 운영자 본인 메일박스' 에 예외 한 줄(자동화 보고는 `reportSender()` 가 본인에게).

## 위험

- 권한: 앱 토큰 Mail.Send 로 `reportSender()` 메일함에서 보낸다. ApplicationAccessPolicy 범위는 미확인 → 배포 뒤 1회 실발송으로 확인. 이 다섯은 Teams 위임 토큰 만료로 보고가 죽던 길이 사라진다.
- 테스트 실발송: `propose-request/route.test.ts` 는 지금 report-send 를 mock 하지 않는다 — T8 에서 막는다.
- 실패 격리: `sendReportMail` 은 던지지 않는다. 일일 보고 발송 실패 → ok:false 기록 → 즉시 알림도 같은 메일 경로라 함께 실패하지만 조용히 끝난다(지금 Teams 구조와 같다).
- 크기: 수십 KB(sendMail 4MB 한도와 무관). 상위 10건 자르기는 그대로.
- 렌더: 클래식 Outlook 은 jinhak 꼴의 mso 분기를 그대로 쓴다. 이식한 단추(VML)만 한 번 본다. 136px 항목 칸에서 긴 잡 이름은 두 줄로 꺾여도 줄이지 않는다(정보가 바뀐다).
- 가드: ops-weekly `no-outbound.test.ts` 는 `features/ops-weekly/` 원문만 훑는다. 인라인 hex 는 기존 메일 템플릿 관행이다. `hooks/design-lint.sh` 가 .ts 의 hex 를 경고하면 메일 템플릿 예외임을 확인한다.
- 범위 밖(언급만): 배정 제안 링크 `?tab=proposals` 가 #1214 탭 개편 뒤에도 맞는지, `escapeHtml` 사본 19곳 통합.

## 검증

- 바뀐 파일의 소비처 vitest(`--maxWorkers=1`, PC 메모리 제약 — 전체 테스트·빌드·e2e·dev 서버는 CI 가 한다), `npx tsc --noEmit`, 바뀐 파일 eslint.
- 다섯 메일 HTML 을 일회용 스크립트로 scratchpad 에 그려 화면으로 확인(레포에 남기지 않는다).
- 사용자 확인 후 본인에게 시험 메일 한 통 — 모양 확인.
- 배포 뒤 일일 보고 [지금 실행] 1회: 받은편지함 1통 · 보낸편지함 0통.
