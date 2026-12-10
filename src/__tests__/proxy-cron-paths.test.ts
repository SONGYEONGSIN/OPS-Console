import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * `CRON_SECRET` 으로 지키는 endpoint 는 인증 가드에서 빼야 한다.
 *
 * 빼지 않으면 `proxy.ts` 가 **307 로 /login 에 돌려보낸다.** 라우트는 멀쩡한데
 * 호출자는 리다이렉트만 받는다 — 타입 검사도 테스트도 못 잡고, 배포 후에야
 * 드러난다. 심박(`/api/pollers/heartbeat`)이 그렇게 한 번 걸렸다(2026-08-21).
 *
 * 새 폴러 창구를 만들면 이 테스트가 파일을 짚어 실패한다.
 */
const proxy = readFileSync(join(process.cwd(), "src/proxy.ts"), "utf8");

/**
 * 세션 없이 불리는 창구 — 폴러·cron(CRON_SECRET), Teams 봇(JWT), 폰 Tasker
 * (SMS_INGEST_SECRET). 인증은 라우트 안에서 하므로 전부 공개 경로여야 한다.
 */
const SESSIONLESS_ROUTES = [
  "/api/pollers/heartbeat",
  "/api/assistant/claude/claim",
  "/api/postal/extract",
  "/api/automations/run",
  "/api/closing/run-log",
  // 주간보고 개발 구분 — 회사 PC 수집기가 인제스트·실행 기록을 보낸다(CRON_SECRET). /run-log 는 접두사로 함께 열린다.
  "/api/ops-weekly/dev-status",
  "/api/invoice/amounts",
  // Teams 봇 — Bot Framework 가 부르는 자리라 세션이 없다.
  "/api/teams/messages",
  "/api/teams/flush",
  "/api/teams/poll",
  // SMS 인증번호 우편함 — 스크래퍼(CRON_SECRET)와 폰(SMS_INGEST_SECRET).
  "/api/sms-codes/consume",
  "/api/sms-codes/inbound",
  // 배정 판정 큐 — 회사 PC 폴러가 claim 하고 결과를 회신한다(CRON_SECRET).
  "/api/assignments/propose-request",
  // SMS 현황 최신화 큐 — 회사 PC 폴러가 claim 하고 결과를 보고한다(CRON_SECRET).
  "/api/sms-status-refresh/request",
  // 학교 제출서류 판독 큐 — 회사 PC 폴러가 claim 하고 결과를 보고한다(CRON_SECRET).
  "/api/sms-doc-verify",
];

describe("proxy — 세션 없는 창구", () => {
  it("전부 PUBLIC_PATHS 에 있다", () => {
    const missing = SESSIONLESS_ROUTES.filter((r) => !proxy.includes(`"${r}"`));
    expect(
      missing,
      `PUBLIC_PATHS 에 없으면 307로 /login 에 돌려보냅니다:\n${missing.join("\n")}`,
    ).toEqual([]);
  });
});
