import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockSendGraphMail } = vi.hoisted(() => ({
  mockSendGraphMail: vi.fn(),
}));

vi.mock("@/lib/microsoft/sendmail", () => ({
  sendGraphMail: mockSendGraphMail,
}));

import {
  buildApprovalNoticeMail,
  sendApprovalNotice,
  type ApprovalNotice,
} from "../approval-notify";

const base: ApprovalNotice = {
  kind: "request",
  senderEmail: "author@jinhakapply.com",
  to: { email: "leader@jinhakapply.com", name: "송영신" },
  report: {
    title: "결제 오류 안내",
    university: "한양대학교",
    authorName: "홍길동",
  },
};

const APP_URL = "https://ops.example.com";

beforeEach(() => {
  mockSendGraphMail.mockReset();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
  vi.stubEnv("MAIL_DRY_RUN", "false");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildApprovalNoticeMail — 제목", () => {
  it("request → 승인 요청", () => {
    expect(buildApprovalNoticeMail(base).subject).toBe(
      "[운영부 상황실] 경위서 승인 요청 — 한양대학교 결제 오류 안내",
    );
  });

  it("director-request → 부장 승인 요청", () => {
    expect(
      buildApprovalNoticeMail({ ...base, kind: "director-request" }).subject,
    ).toBe("[운영부 상황실] 경위서 부장 승인 요청 — 한양대학교 결제 오류 안내");
  });

  it("rejected → 반려", () => {
    expect(
      buildApprovalNoticeMail({ ...base, kind: "rejected", reason: "보완" })
        .subject,
    ).toBe("[운영부 상황실] 경위서 반려 — 한양대학교 결제 오류 안내");
  });

  it("approved → 승인 완료", () => {
    expect(buildApprovalNoticeMail({ ...base, kind: "approved" }).subject).toBe(
      "[운영부 상황실] 경위서 승인 완료 — 한양대학교 결제 오류 안내",
    );
  });

  it("대학이 null 이면 제목만 붙는다", () => {
    expect(
      buildApprovalNoticeMail({
        ...base,
        report: { ...base.report, university: null },
      }).subject,
    ).toBe("[운영부 상황실] 경위서 승인 요청 — 결제 오류 안내");
  });
});

describe("buildApprovalNoticeMail — 본문", () => {
  it("작성자 이름과 요청 링크(?report=pending)가 들어간다", () => {
    const { html } = buildApprovalNoticeMail(base);
    expect(html).toContain("홍길동");
    expect(html).toContain(`${APP_URL}/dashboard/incidents?report=pending`);
  });

  it("director-request 도 요청 링크다", () => {
    const { html } = buildApprovalNoticeMail({
      ...base,
      kind: "director-request",
    });
    expect(html).toContain(`${APP_URL}/dashboard/incidents?report=pending`);
  });

  it("결과 종류(approved) 링크는 /dashboard/incidents 이고 pending 이 없다", () => {
    const { html } = buildApprovalNoticeMail({ ...base, kind: "approved" });
    expect(html).toContain(`${APP_URL}/dashboard/incidents`);
    expect(html).not.toContain("report=pending");
  });

  it("rejected 는 반려 사유가 들어가고 결과 링크다", () => {
    const { html } = buildApprovalNoticeMail({
      ...base,
      kind: "rejected",
      reason: "경위 설명을 보완해 주세요",
    });
    expect(html).toContain("경위 설명을 보완해 주세요");
    expect(html).not.toContain("report=pending");
  });

  it("제목·사유·이름을 HTML 이스케이프한다", () => {
    const { html } = buildApprovalNoticeMail({
      ...base,
      kind: "rejected",
      reason: "<b>사유</b>",
      report: {
        title: "<b>제목</b>",
        university: "한양대학교",
        authorName: "<i>홍</i>",
      },
    });
    expect(html).toContain("&lt;b&gt;제목&lt;/b&gt;");
    expect(html).toContain("&lt;b&gt;사유&lt;/b&gt;");
    expect(html).toContain("&lt;i&gt;홍&lt;/i&gt;");
    expect(html).not.toContain("<b>제목</b>");
    expect(html).not.toContain("<b>사유</b>");
  });
});

describe("sendApprovalNotice", () => {
  it("to 가 null 이면 skipped, 호출 0회", async () => {
    const r = await sendApprovalNotice({ ...base, to: null });
    expect(r).toEqual({ status: "skipped" });
    expect(mockSendGraphMail).not.toHaveBeenCalled();
  });

  it("받는 사람 = 보내는 사람이면 skipped", async () => {
    const r = await sendApprovalNotice({
      ...base,
      to: { email: base.senderEmail, name: "본인" },
    });
    expect(r).toEqual({ status: "skipped" });
    expect(mockSendGraphMail).not.toHaveBeenCalled();
  });

  it("MAIL_DRY_RUN=true 면 dry_run, 호출 0회", async () => {
    vi.stubEnv("MAIL_DRY_RUN", "true");
    const r = await sendApprovalNotice(base);
    expect(r).toEqual({ status: "dry_run" });
    expect(mockSendGraphMail).not.toHaveBeenCalled();
  });

  it("정상 발송 — 본인 메일함에서, cc 키 없이", async () => {
    mockSendGraphMail.mockResolvedValue({ ok: true, messageId: "m1" });
    const r = await sendApprovalNotice(base);
    expect(r).toEqual({ status: "sent" });
    expect(mockSendGraphMail).toHaveBeenCalledTimes(1);
    const { subject, html } = buildApprovalNoticeMail(base);
    expect(mockSendGraphMail).toHaveBeenCalledWith({
      senderUserId: "author@jinhakapply.com",
      toEmail: "leader@jinhakapply.com",
      toName: "송영신",
      subject,
      html,
    });
    const args = mockSendGraphMail.mock.calls[0][0] as Record<string, unknown>;
    expect("cc" in args).toBe(false);
  });

  it("sendGraphMail 이 {ok:false} 면 failed", async () => {
    mockSendGraphMail.mockResolvedValue({ ok: false, error: "401" });
    const r = await sendApprovalNotice(base);
    expect(r).toEqual({ status: "failed", error: "401" });
  });

  it("sendGraphMail 이 던지면 failed (던지지 않는다)", async () => {
    mockSendGraphMail.mockRejectedValue(new Error("boom"));
    const r = await sendApprovalNotice(base);
    expect(r).toEqual({ status: "failed", error: "boom" });
  });
});

describe("리뷰 반영", () => {
  it("NEXT_PUBLIC_APP_URL 이 없으면 다른 메일과 같은 기본 주소로 절대 링크를 만든다", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined as unknown as string);
    vi.stubEnv("FOLIO_BASE_URL", undefined as unknown as string);
    const { html } = buildApprovalNoticeMail(base);
    expect(html).toContain('href="http://localhost:3000/dashboard/incidents?report=pending"');
  });

  it("Graph 가 응답하지 않으면 시간 초과로 failed — 결재 처리를 붙잡지 않는다", async () => {
    vi.useFakeTimers();
    try {
      mockSendGraphMail.mockReturnValue(new Promise(() => {}));
      const p = sendApprovalNotice(base);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await p).toEqual({ status: "failed", error: "메일 발송 시간 초과(15초)" });
    } finally {
      vi.useRealTimers();
    }
  });
});
