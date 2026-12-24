import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DIGEST_COPY } from "../../digest";
import { POLLER_COPY } from "../../digest-pollers";
import type { ReportMail } from "../../report-mail/layout";

const h = vi.hoisted(() => ({
  getAutomationStatuses: vi.fn(),
  getAutomationRunLog: vi.fn(),
  sendReportMail: vi.fn(),
  loadPollerStatuses: vi.fn(),
}));

vi.mock("../../queries", () => ({
  getAutomationStatuses: h.getAutomationStatuses,
}));
vi.mock("../../run-logs", () => ({
  getAutomationRunLog: h.getAutomationRunLog,
}));
vi.mock("../../report-send", () => ({
  sendReportMail: h.sendReportMail,
}));
vi.mock("@/features/system-status/queries", () => ({
  loadPollerStatuses: h.loadPollerStatuses,
}));

import { runAutomationDigest } from "../automation-digest";

const status = (over: Record<string, unknown> = {}) => ({
  id: "job-a",
  label: "잡 A",
  description: "",
  scheduleInfo: "",
  cadence: "weekday" as const,
  cooldownMinutes: 0,
  lastRunAt: "2026-08-06T09:00:00+09:00",
  cooldownRemainingMinutes: 0,
  enabled: true,
  localOnly: false,
  manualOnly: false,
  ...over,
});

/** loadPollerStatuses 한 줄 — 판정 밖의 칸(table·sample 등)은 보고에 안 쓴다 */
const poller = (over: Record<string, unknown> = {}) => ({
  id: "assistant",
  label: "어시스턴트",
  table: "assistant_requests",
  thresholdMinutes: 2,
  heartbeatStaleMinutes: 5,
  hint: "회사 PC 작업 스케줄러의 어시스턴트 폴러를 확인하세요",
  verdict: "working",
  detail: "살아 있습니다 — 심박 1분 전",
  waitedMinutes: null,
  sample: {},
  ...over,
});

const sentMail = () => h.sendReportMail.mock.calls[0][0] as ReportMail;

describe("runAutomationDigest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-06T11:00:00+09:00"));
    h.getAutomationRunLog.mockResolvedValue([]);
    h.loadPollerStatuses.mockResolvedValue([]);
    h.sendReportMail.mockResolvedValue({ sent: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("자기 자신은 집계에서 뺀다 — 보고가 보고를 보고하면 소음이다", async () => {
    h.getAutomationStatuses.mockResolvedValue([
      status(),
      status({ id: "automation-digest", label: "자동화 일일 보고" }),
    ]);
    const result = await runAutomationDigest();
    expect(h.getAutomationRunLog).toHaveBeenCalledTimes(1);
    expect(h.getAutomationRunLog).toHaveBeenCalledWith("job-a");
    expect(result.message).toContain("잡 1");
  });

  it("오늘(KST) 실행분만 집계한다", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    h.getAutomationRunLog.mockResolvedValue([
      {
        ranAt: "2026-08-06T09:08:00+09:00",
        ok: false,
        skipped: false,
        message: "오늘 실패",
      },
      {
        ranAt: "2026-08-05T09:08:00+09:00",
        ok: false,
        skipped: false,
        message: "어제 실패",
      },
    ]);
    const result = await runAutomationDigest();
    const { html } = sentMail();
    expect(html).toContain("오늘 실패");
    expect(html).not.toContain("어제 실패");
    expect(result.message).toContain("실패 1");
  });

  it("일일 보고 메일 한 통을 보낸다 — 제목에 오늘 날짜", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    await runAutomationDigest();
    expect(h.sendReportMail).toHaveBeenCalledTimes(1);
    expect(sentMail().subject).toBe(
      `[운영부 상황실] ${DIGEST_COPY.subject("08. 06.")}`,
    );
  });

  it("회사 PC 폴러를 함께 싣는다 — 멈춘 것은 이름·내용·할 일까지", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    h.loadPollerStatuses.mockResolvedValue([
      poller(),
      poller({
        id: "postal-extract",
        label: "우편물 판독",
        verdict: "stopped",
        detail: "3건이 12분째 대기 중입니다",
        hint: "회사 PC의 우편물 판독 폴러를 확인하세요",
      }),
    ]);
    const result = await runAutomationDigest();
    const { html } = sentMail();
    expect(html).toContain(`<b>${POLLER_COPY.title}</b>`);
    expect(html).toContain(
      `>${POLLER_COPY.working(1)} · ${POLLER_COPY.stoppedCount(1)}</p>`,
    );
    expect(html).toContain(">우편물 판독</span>");
    expect(html).toContain(">3건이 12분째 대기 중입니다</p>");
    expect(html).toContain(">회사 PC의 우편물 판독 폴러를 확인하세요</p>");
    // 미리보기에도 — 받은편지함 목록에서 바로 보인다
    expect(html).toContain(DIGEST_COPY.pollersStopped(1));
    expect(result.message).toContain("폴러 멈춤 1");
  });

  it("폴러는 보고 시각으로 판정한다", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    await runAutomationDigest();
    expect(h.loadPollerStatuses).toHaveBeenCalledWith(
      new Date("2026-08-06T11:00:00+09:00"),
    );
  });

  it("폴러 상태를 못 읽어도 보고는 보낸다 — 폴러 섹션만 빠진다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.getAutomationStatuses.mockResolvedValue([status()]);
    h.loadPollerStatuses.mockRejectedValue(new Error("DB 조회 실패"));
    const result = await runAutomationDigest();
    expect(h.sendReportMail).toHaveBeenCalledTimes(1);
    expect(sentMail().html).not.toContain(`<b>${POLLER_COPY.title}</b>`);
    expect(result.ok).toBe(true);
    expect(result.message).toContain("폴러 상태 조회 실패");
  });

  it("발송에 성공하면 ok", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    const result = await runAutomationDigest();
    expect(result.ok).toBe(true);
    expect(result.message).toContain("발송");
  });

  it("DRY RUN이면 보내지 않고도 ok", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    h.sendReportMail.mockResolvedValue({ sent: false, dryRun: true });
    const result = await runAutomationDigest();
    expect(result.ok).toBe(true);
    expect(result.message).toContain("DRY RUN");
  });

  it("발송에 실패하면 ok=false + 사유 — 집계 요약은 그대로 남긴다", async () => {
    h.getAutomationStatuses.mockResolvedValue([status()]);
    h.sendReportMail.mockResolvedValue({
      sent: false,
      error: "unauthorized: Access denied",
    });
    const result = await runAutomationDigest();
    expect(result).toEqual({
      ok: false,
      message:
        "잡 1 · 실패 0 · 미실행 0 · 폴러 멈춤 0 — 발송 실패: unauthorized: Access denied",
    });
  });
});
