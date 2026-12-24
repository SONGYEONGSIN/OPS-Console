import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({
  sendGraphMail: vi.fn(),
}));

vi.mock("@/lib/microsoft/sendmail", () => ({
  sendGraphMail: h.sendGraphMail,
}));

import { reportSender, sendReportMail } from "../report-send";

const ENV_KEYS = [
  "TEAMS_AUTOMATION_SENDER",
  "TEAMS_BRIEFING_SENDER",
  "AUTOMATION_REPORT_DRY_RUN",
] as const;

describe("report-send", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of ENV_KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("발신자는 전용 env → 브리핑 env → 기본값 순으로 정해진다", () => {
    expect(reportSender()).toBe("ys1114@jinhakapply.com");
    process.env.TEAMS_BRIEFING_SENDER = "briefing@x.com";
    expect(reportSender()).toBe("briefing@x.com");
    process.env.TEAMS_AUTOMATION_SENDER = "auto@x.com";
    expect(reportSender()).toBe("auto@x.com");
  });

  describe("sendReportMail — 본인 메일함에서 본인에게", () => {
    const mail = { subject: "[운영부 상황실] 시험", html: "<p>본문</p>" };

    beforeEach(() => {
      h.sendGraphMail.mockResolvedValue({ ok: true, messageId: "m-1" });
    });

    it("보낸 사람 = 받는 사람 = reportSender(), 보낸편지함에 남기지 않는다", async () => {
      process.env.TEAMS_AUTOMATION_SENDER = "auto@x.com";
      const result = await sendReportMail(mail);
      expect(result).toEqual({ sent: true });
      expect(h.sendGraphMail).toHaveBeenCalledWith({
        senderUserId: "auto@x.com",
        toEmail: "auto@x.com",
        subject: "[운영부 상황실] 시험",
        html: "<p>본문</p>",
        saveToSentItems: false,
      });
    });

    it("DRY RUN이면 보내지 않는다", async () => {
      process.env.AUTOMATION_REPORT_DRY_RUN = "true";
      const result = await sendReportMail(mail);
      expect(result).toEqual({ sent: false, dryRun: true });
      expect(h.sendGraphMail).not.toHaveBeenCalled();
    });

    it("Graph 가 거절하면 그 사유를 돌려준다", async () => {
      h.sendGraphMail.mockResolvedValue({
        ok: false,
        error: "unauthorized: Access denied",
      });
      const result = await sendReportMail(mail);
      expect(result).toEqual({
        sent: false,
        error: "unauthorized: Access denied",
      });
    });

    it("발송이 던져도 예외를 올리지 않는다 — 보고 때문에 잡이 죽으면 안 된다", async () => {
      h.sendGraphMail.mockRejectedValue(new Error("network down"));
      const result = await sendReportMail(mail);
      expect(result.sent).toBe(false);
      expect(result.error).toContain("network down");
    });
  });
});
