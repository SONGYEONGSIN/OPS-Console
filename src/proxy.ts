import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

/** 인증 없이 접근 가능한 라우트. 정확 일치 또는 prefix 매치.
 *  /api/data-requests/dispatch — pg_cron이 쿠키 세션 없이 호출. 라우트 내부에서
 *  /api/backup-requests/dispatch — 동일 (PR-6 예약 발송 cron 진입점)
 *  /api/open-notices/dispatch — 동일 (오픈안내 예약 발송 cron 진입점)
 *  /api/automations/run — GitHub Actions / 외부 cron 진입점 (receivables 등 jobId 자동화).
 *  /api/closing/ingest — Moa 스크래퍼(GitHub Actions)가 마감 스냅샷을 적재.
 *  /api/invoice/amounts — 회사 PC 폴러가 Moa 정산 금액을 적재(계산서 청구금액).
 *  /api/closing/run-log — 스크래퍼가 실행 결과(success/skipped/failed)를 보고.
 *  /api/closing/scrape-request — 회사 PC 폴러가 로컬 실행 요청을 claim/완료 보고.
 *  /api/entertest/test-request — 회사 PC 폴러가 테스트 실행 요청을 claim/완료 보고.
 *  /api/entertest/ingest — entertest 테스트 러너가 케이스별 결과를 적재.
 *  /api/dev-controls/analyze-request — 회사 PC 폴러가 개발탭 수동 분석 요청을 claim/완료 보고.
 *  /api/assistant/claude/claim — 회사 PC 상주 폴러가 어시스턴트 질문을 claim/답 보고.
 *  /api/postal/extract — 회사 PC 폴러가 영수증 판독 요청을 claim/결과 보고.
 *  /api/sms-status-refresh/request — 회사 PC 폴러가 SMS 현황 최신화 요청을 claim/결과 보고.
 *  /api/sms-doc-verify — 회사 PC 폴러가 학교 제출서류 판독 요청을 claim/결과 보고.
 *  /api/pollers/heartbeat — 회사 PC 폴러들이 1분마다 '살아있음'을 남긴다.
 *  /api/assistant/tools — 폴러가 Claude에게 붙여준 도구가 호출(일정 조회 등).
 *  /api/assistant/bot — 사내 Teams 봇 서버가 질문을 같은 큐에 적재/조회.
 *    접두사 매칭이라 이 아래 새 라우트는 자동으로 public이 된다 — 반드시
 *    라우트 안에서 CRON_SECRET을 검사할 것.
 *    (웹 창구 /api/assistant/claude 는 세션이 필요하므로 여기 넣지 않는다.)
 *  /api/team-briefing — 상시 맥 launchd가 주간 브리핑 초안 조회(draft)/발행(publish).
 *  /api/ratio-audit — 로컬 경쟁률 세팅 점검 스크래퍼(scripts/moa-ratio/audit.py)가
 *  대상 조회(targets)/결과 인제스트(ingest)에 호출.
 *  CRON_SECRET 헤더로 자체 인증하므로 미들웨어 인증 가드는 통과시킨다. */
const PUBLIC_PATHS = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
  "/api/data-requests/dispatch",
  "/api/backup-requests/dispatch",
  "/api/open-notices/dispatch",
  "/api/automations/run",
  "/api/closing/ingest",
  "/api/invoice/amounts",
  // Teams 봇 — Bot Framework 가 부르는 자리라 세션이 없다. 대신 라우트가 JWT 를
  // 검증하고(messages), CRON_SECRET 을 본다(flush).
  "/api/teams/messages",
  "/api/teams/flush",
  "/api/teams/poll",
  "/api/closing/run-log",
  "/api/ops-weekly/dev-status",
  "/api/closing/scrape-request",
  "/api/ai-tips/candidates",
  "/api/entertest/test-request",
  "/api/entertest/ingest",
  "/api/dev-controls/analyze-request",
  "/api/assistant/claude/claim",
  // 배정 판정 큐 — 회사 PC 폴러가 claim 하고 결과를 회신한다(CRON_SECRET).
  "/api/assignments/propose-request",
  "/api/assistant/tools",
  "/api/assistant/bot",
  "/api/postal/extract",
  "/api/pollers/heartbeat",
  "/api/team-briefing",
  "/api/ratio-audit",
  // SMS 인증번호 우편함. inbound 는 폰(Tasker)이 SMS_INGEST_SECRET 으로, consume 은
  // 스크래퍼가 CRON_SECRET 으로 — 둘 다 라우트 안에서 검사한다. `/api/sms-codes` 로
  // 뭉뚱그리지 않는다: 접두사 매칭이라 그 아래 새 라우트가 자동으로 공개된다.
  "/api/sms-codes/inbound",
  "/api/sms-codes/consume",
  // SMS 현황 최신화 큐 — 정확한 경로로 둔다(접두사 매칭이라 상위로 묶으면 새 라우트가 공개된다).
  "/api/sms-status-refresh/request",
  // 학교 제출서류 판독 큐 — 정확한 경로로 둔다(접두사 매칭이라 상위로 묶으면 새 라우트가 공개된다).
  "/api/sms-doc-verify",
  /** 분석보고서 외부 공유 — share_token 으로 접근. 토큰 검증은 라우트 내부에서. */
  "/r",
];

export async function proxy(request: NextRequest) {
  const { supabaseResponse, user } = await updateSession(request);
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

  // 미인증 + 비공개 → /login으로 보냄
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // 이미 로그인했는데 /login 접근 → /dashboard
  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

/** 회사 PC 폴러가 2~3초·1분마다 부르는 창구는 미들웨어를 안 태운다 — Vercel 은
 *  미들웨어도 함수 호출로 세서 요청 1건이 호출 2회가 된다(실측: CDN 요청 2.38M ↔
 *  호출 4.76M/월). 어차피 PUBLIC_PATHS 라 여기서 할 일이 없고, 인증은 라우트가
 *  CRON_SECRET 으로 한다. PUBLIC_PATHS 에서는 빼지 않는다(matcher 가 바뀌어도 안전). */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/assistant/claude/claim$|api/postal/extract$|api/sms-doc-verify$|api/pollers/heartbeat$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
