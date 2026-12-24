import { describe, it, expect, vi, beforeEach } from "vitest";
import type { RatioAuditIngest, RatioFinding } from "../schemas";
import { RATIO_ADMIN_COPY } from "../admin-mail";

const h = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  ensureOneOnOneChat: vi.fn(),
  sendTeamsChatMessage: vi.fn(),
  loadRatioAuditExceptions: vi.fn(),
  /** 관리자 요약 메일 — 이 mock 이 없으면 테스트가 실제 Graph 발송 경로를 탄다. */
  sendReportMail: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: h.from }),
}));
vi.mock("@/lib/microsoft/teams", () => ({
  ensureOneOnOneChat: h.ensureOneOnOneChat,
  sendTeamsChatMessage: h.sendTeamsChatMessage,
}));
vi.mock("../exceptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../exceptions")>()),
  loadRatioAuditExceptions: h.loadRatioAuditExceptions,
}));
vi.mock("@/features/automations/report-send", () => ({
  sendReportMail: h.sendReportMail,
}));
// 관리자 요약 렌더 — 실제 렌더를 감싼 spy. 렌더가 던지는 경우만 mockImplementationOnce 로 바꾼다.
vi.mock("../admin-mail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../admin-mail")>();
  return { ...actual, adminRatioAuditMail: vi.fn(actual.adminRatioAuditMail) };
});

/** 관리자 요약 메일 1통 — `{ subject, html }` */
const adminMail = () =>
  h.sendReportMail.mock.calls[0][0] as { subject: string; html: string };

function finding(university: string, operatorName: string): RatioFinding {
  return {
    serviceId: 1,
    seq: 1,
    universityName: university,
    serviceName: "수시",
    operatorName,
    scheduleLines: [
      "2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
    ],
    items: [
      {
        type: "schedule",
        field: "top",
        found: "9월 11일",
        expect: "9월 10일",
        quote: "",
      },
    ],
  };
}

const base: RatioAuditIngest = {
  kind: "schedule",
  scannedCount: 40,
  findings: [],
  linkErrors: [],
  skipped: [],
};

const OPERATORS = [
  { name: "김지나", email: "kjn@jinhakapply.com" },
  { name: "이해영", email: "lhy@jinhakapply.com" },
];

describe("dispatchRatioAudit", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const fn of Object.values(h)) fn.mockReset();
    process.env.TEAMS_RATIO_AUDIT_SENDER = "sender@jinhakapply.com";
    h.select.mockResolvedValue({ data: OPERATORS, error: null });
    h.from.mockReturnValue({ select: h.select });
    h.ensureOneOnOneChat.mockImplementation(
      async (args: { targetEmail: string }) => `chat:${args.targetEmail}`,
    );
    h.sendTeamsChatMessage.mockResolvedValue({ id: "msg" });
    h.loadRatioAuditExceptions.mockResolvedValue(new Set<string>());
    h.sendReportMail.mockResolvedValue({ sent: true });
  });

  it("담당자별 1:1 채팅으로 본인 담당 건만 보낸다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [
        finding("한국체육대학교", "김지나"),
        finding("대구가톨릭대학교", "이해영"),
        finding("수원대학교", "김지나"),
      ],
    });

    expect(r.sent).toBe(2);
    expect(h.ensureOneOnOneChat).toHaveBeenCalledTimes(2);
    const targets = h.sendTeamsChatMessage.mock.calls.map((c) => c[0].chatId);
    expect(targets).toContain("chat:kjn@jinhakapply.com");
    expect(targets).toContain("chat:lhy@jinhakapply.com");
    // 관리자 요약은 메일로 간다 — Teams 는 담당자 둘뿐이다.
    expect(targets).toHaveLength(2);

    const toKim = h.sendTeamsChatMessage.mock.calls.find(
      (c) => c[0].chatId === "chat:kjn@jinhakapply.com",
    )![0].html;
    expect(toKim).toContain("한국체육대학교");
    expect(toKim).toContain("수원대학교");
    // 남의 담당 건이 섞이면 안 된다.
    expect(toKim).not.toContain("대구가톨릭대학교");
  });

  it("operators에 없는 담당자 건은 개인 발송 없이 관리자 요약 메일로 취합한다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [
        finding("가천대학교", "없는사람"),
        finding("한국체육대학교", "김지나"),
      ],
    });

    expect(r.sent).toBe(1);
    expect(r.unassignedCount).toBe(1);
    expect(r.adminNotified).toBe(true);
    expect(r.adminError).toBeUndefined();
    expect(h.sendReportMail).toHaveBeenCalledTimes(1);
    expect(adminMail().html).toContain("가천대학교");
    expect(adminMail().html).not.toContain("한국체육대학교");
  });

  it("영업팀은 개인 발송 대상이 아니다 — 같은 이름이어도 관리자 요약으로 취합한다", async () => {
    h.select.mockResolvedValue({
      data: [...OPERATORS, { name: "윤영호", email: "yyh@jinhakapply.com", team: "영업팀" }],
      error: null,
    });
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [finding("한서대학교", "윤영호")],
    });
    expect(r.sent).toBe(0);
    expect(r.unassignedCount).toBe(1);
    expect(h.ensureOneOnOneChat).not.toHaveBeenCalled();
  });

  it("담당자 이름이 비어 있어도 조용히 사라지지 않고 관리자에게 간다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [finding("가천대학교", "")],
    });
    expect(r.sent).toBe(0);
    expect(r.unassignedCount).toBe(1);
    expect(r.adminNotified).toBe(true);
  });

  it("개인 발송이 실패해도 나머지는 계속 보내고 실패를 관리자에게 알린다", async () => {
    h.sendTeamsChatMessage.mockImplementation(
      async (args: { chatId: string }) => {
        if (args.chatId === "chat:kjn@jinhakapply.com")
          throw new Error("graph 500");
        return { id: "msg" };
      },
    );
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [
        finding("한국체육대학교", "김지나"),
        finding("대구가톨릭대학교", "이해영"),
      ],
    });

    expect(r.sent).toBe(1);
    expect(r.failed).toEqual([{ operatorName: "김지나", reason: "graph 500" }]);
    expect(adminMail().html).toContain("김지나");
    expect(adminMail().html).toContain("graph 500");
  });

  it("관리자 요약은 Teams 가 아니라 본인 메일로 보낸다 — 제목은 스케줄 점검", async () => {
    // 개인 발송할 사람이 없는 실행이다 — Teams 는 한 번도 불리지 않아야 한다.
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [finding("가천대학교", "없는사람")],
    });
    expect(r.adminNotified).toBe(true);
    expect(h.sendTeamsChatMessage).not.toHaveBeenCalled();
    expect(h.sendReportMail).toHaveBeenCalledTimes(1);
    expect(adminMail().subject).toBe(
      `[운영부 상황실] ${RATIO_ADMIN_COPY.kind.schedule}`,
    );
  });

  it("관리자 요약 메일이 실패하면 adminNotified:false 에 그 사유 — 개인 발송 결과는 그대로", async () => {
    h.sendReportMail.mockResolvedValue({
      sent: false,
      error: "unauthorized: Access denied",
    });
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [
        finding("가천대학교", "없는사람"),
        finding("한국체육대학교", "김지나"),
      ],
    });
    expect(r.sent).toBe(1);
    expect(r.adminNotified).toBe(false);
    expect(r.adminError).toBe("unauthorized: Access denied");
  });

  it("DRY RUN 이면 보내지 않았다는 사정을 adminError 에 남긴다", async () => {
    h.sendReportMail.mockResolvedValue({ sent: false, dryRun: true });
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [finding("가천대학교", "없는사람")],
    });
    expect(r.adminNotified).toBe(false);
    expect(r.adminError).toMatch(/AUTOMATION_REPORT_DRY_RUN/);
  });

  it("관리자 요약 렌더가 던져도 개인 발송 결과는 그대로 — adminNotified:false 에 사유, 메일은 안 보낸다", async () => {
    h.sendTeamsChatMessage.mockImplementation(
      async (args: { chatId: string }) => {
        if (args.chatId === "chat:kjn@jinhakapply.com")
          throw new Error("graph 500");
        return { id: "msg" };
      },
    );
    const { adminRatioAuditMail } = await import("../admin-mail");
    vi.mocked(adminRatioAuditMail).mockImplementationOnce(() => {
      throw new Error("관리자 요약 렌더 실패");
    });
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [
        finding("한국체육대학교", "김지나"),
        finding("대구가톨릭대학교", "이해영"),
        finding("가천대학교", "없는사람"),
      ],
    });

    expect(r.sent).toBe(1);
    expect(r.failed).toEqual([{ operatorName: "김지나", reason: "graph 500" }]);
    expect(r.unassignedCount).toBe(1);
    expect(r.excludedCount).toBe(0);
    expect(r.adminNotified).toBe(false);
    expect(r.adminError).toBe("관리자 요약 렌더 실패");
    expect(h.sendReportMail).not.toHaveBeenCalled();
  });

  it("이상·링크오류·건너뜀이 모두 없으면 아무에게도 보내지 않는다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit(base);
    expect(h.sendTeamsChatMessage).not.toHaveBeenCalled();
    expect(h.sendReportMail).not.toHaveBeenCalled();
    expect(r.sent).toBe(0);
    expect(r.adminNotified).toBe(false);
  });

  it("이상은 없어도 링크오류가 있으면 관리자에게 알린다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      linkErrors: [
        {
          serviceId: 7,
          url: "https://x.test/a.html",
          status: 404,
          reason: "",
          universityName: "",
          serviceName: "",
          operatorName: "",
        },
      ],
    });
    expect(r.adminNotified).toBe(true);
    expect(h.sendReportMail).toHaveBeenCalledTimes(1);
    expect(h.sendTeamsChatMessage).not.toHaveBeenCalled();
  });
});

describe("dispatchRatioAudit — 페이지 점검(kind=page)", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const fn of Object.values(h)) fn.mockReset();
    process.env.TEAMS_RATIO_AUDIT_SENDER = "sender@jinhakapply.com";
    h.select.mockResolvedValue({ data: OPERATORS, error: null });
    h.from.mockReturnValue({ select: h.select });
    h.ensureOneOnOneChat.mockImplementation(
      async (args: { targetEmail: string }) => `chat:${args.targetEmail}`,
    );
    h.sendTeamsChatMessage.mockResolvedValue({ id: "msg" });
    h.loadRatioAuditExceptions.mockResolvedValue(new Set<string>());
    h.sendReportMail.mockResolvedValue({ sent: true });
  });

  function link(serviceId: number, university: string, operatorName: string) {
    return {
      serviceId,
      url: `https://addon.test/RatioH/Ratio${serviceId}1.html`,
      status: 404,
      reason: "",
      universityName: university,
      serviceName: "수시모집",
      operatorName,
    };
  }

  it("링크오류를 담당자 개인 채팅으로 보낸다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      kind: "page",
      linkErrors: [
        link(1, "가천대학교", "김지나"),
        link(2, "연세대학교", "이해영"),
      ],
    });

    expect(r.sent).toBe(2);
    const targets = h.sendTeamsChatMessage.mock.calls.map((c) => c[0].chatId);
    expect(targets).toContain("chat:kjn@jinhakapply.com");
    expect(targets).toContain("chat:lhy@jinhakapply.com");
    expect(targets).toHaveLength(2);
    const toKim = h.sendTeamsChatMessage.mock.calls.find(
      (c) => c[0].chatId === "chat:kjn@jinhakapply.com",
    )![0].html;
    expect(toKim).toContain("페이지 점검");
    expect(toKim).toContain("가천대학교");
    expect(toKim).not.toContain("연세대학교");
  });

  it("페이지 점검에서는 스케줄 이상(findings)을 보내지 않는다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    await dispatchRatioAudit({
      ...base,
      kind: "page",
      findings: [finding("한국체육대학교", "김지나")],
      linkErrors: [link(1, "가천대학교", "김지나")],
    });
    const toKim = h.sendTeamsChatMessage.mock.calls.find(
      (c) => c[0].chatId === "chat:kjn@jinhakapply.com",
    )![0].html;
    expect(toKim).not.toContain("한국체육대학교");
  });

  it("담당자를 못 찾은 링크오류는 관리자 취합으로 간다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      kind: "page",
      linkErrors: [link(9, "미상대학교", "없는사람")],
    });
    expect(r.sent).toBe(0);
    expect(r.unassignedCount).toBe(1);
    expect(adminMail().html).toContain("미상대학교");
  });

  it("페이지 점검의 관리자 요약도 본인 메일로 — 제목은 페이지 점검(D1)", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      kind: "page",
      linkErrors: [link(9, "미상대학교", "없는사람")],
    });
    expect(r.adminNotified).toBe(true);
    expect(h.sendTeamsChatMessage).not.toHaveBeenCalled();
    expect(adminMail().subject).toBe(
      `[운영부 상황실] ${RATIO_ADMIN_COPY.kind.page}`,
    );
  });

  it("링크오류가 없으면 아무에게도 보내지 않는다", async () => {
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({ ...base, kind: "page" });
    expect(h.sendTeamsChatMessage).not.toHaveBeenCalled();
    expect(h.sendReportMail).not.toHaveBeenCalled();
    expect(r.sent).toBe(0);
  });
});

describe("dispatchRatioAudit — 예외 처리", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const fn of Object.values(h)) fn.mockReset();
    process.env.TEAMS_RATIO_AUDIT_SENDER = "sender@jinhakapply.com";
    h.select.mockResolvedValue({ data: OPERATORS, error: null });
    h.from.mockReturnValue({ select: h.select });
    h.ensureOneOnOneChat.mockImplementation(
      async (args: { targetEmail: string }) => `chat:${args.targetEmail}`,
    );
    h.sendTeamsChatMessage.mockResolvedValue({ id: "msg" });
    h.loadRatioAuditExceptions.mockResolvedValue(new Set<string>());
    h.sendReportMail.mockResolvedValue({ sent: true });
  });

  function findingFor(serviceId: number, university: string, seq = 1) {
    return {
      ...finding(university, "김지나"),
      serviceId,
      seq,
    };
  }

  it("예외로 등록된 서비스는 담당자에게 보내지 않는다", async () => {
    h.loadRatioAuditExceptions.mockResolvedValue(new Set(["500:1"]));
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [findingFor(500, "연세대학교(서울)")],
    });

    expect(r.sent).toBe(0);
    expect(r.excludedCount).toBe(1);
    // 담당자에게는 안 가고, 관리자 요약만 나간다(제외 사실은 드러나야 한다).
    expect(h.sendTeamsChatMessage).not.toHaveBeenCalled();
    expect(h.sendReportMail).toHaveBeenCalledTimes(1);
  });

  it("예외가 아닌 건은 그대로 발송한다", async () => {
    h.loadRatioAuditExceptions.mockResolvedValue(new Set(["500:1"]));
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [
        findingFor(500, "연세대학교(서울)"),
        findingFor(600, "한국체육대학교"),
      ],
    });

    expect(r.sent).toBe(1);
    expect(r.excludedCount).toBe(1);
    const html = h.sendTeamsChatMessage.mock.calls[0][0].html;
    expect(html).toContain("한국체육대학교");
    expect(html).not.toContain("연세대학교");
  });

  it("예외 때문에 보낼 게 없어져도 관리자에게는 제외 건수를 알린다", async () => {
    h.loadRatioAuditExceptions.mockResolvedValue(new Set(["500:1"]));
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      findings: [findingFor(500, "연세대학교(서울)")],
    });

    expect(r.adminNotified).toBe(true);
    expect(adminMail().html).toContain(RATIO_ADMIN_COPY.excluded(1));
  });

  it("페이지 점검의 링크오류에도 같은 예외가 적용된다", async () => {
    h.loadRatioAuditExceptions.mockResolvedValue(new Set(["700:*"]));
    const { dispatchRatioAudit } = await import("../dispatch");
    const r = await dispatchRatioAudit({
      ...base,
      kind: "page",
      linkErrors: [
        {
          serviceId: 700,
          url: "https://x.test/a.html",
          status: 404,
          reason: "",
          universityName: "가천대학교",
          serviceName: "수시모집",
          operatorName: "김지나",
        },
      ],
    });
    expect(r.sent).toBe(0);
    expect(r.excludedCount).toBe(1);
  });
});
