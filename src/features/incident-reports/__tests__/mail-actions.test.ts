import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/features/auth/queries", () => ({ getCurrentOperator: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/microsoft/sendmail", () => ({ sendGraphMail: vi.fn() }));
vi.mock("@/lib/pdf/incident-report-pdf", () => ({
  renderIncidentReportPdf: vi.fn(async () => Buffer.from("%PDF-fake")),
}));
vi.mock("@/features/worklog/log", () => ({ logActivity: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../sharepoint-register", () => ({
  assignDocNumber: vi.fn(async () => ({ docNumber: "운영2606-0202" })),
  uploadAndLinkReportFile: vi.fn(async () => ({
    sharepointUrl: "https://sp/x.docx",
    ledgerLinked: true,
  })),
}));
vi.mock("@/lib/microsoft/delegated-token", () => ({
  getDelegatedGraphToken: vi.fn(async () => null),
}));
vi.mock("@/features/incidents/queries", () => ({
  getIncidentById: vi.fn(async () => ({
    assignee_name: "김지현",
    assignee_email: "kjh@x.com",
  })),
}));
vi.mock("../queries", () => ({
  resolveApprovalChain: vi.fn(async () => ({
    author: { name: "김지현", email: "kjh@x.com", phone: "02-2013-0605" },
    approver: { name: "송영신", email: "ys@x.com", role: "팀장" },
    director: { name: "허승철", role: "부장" },
    ceo: { name: "이이화", role: "이사" },
  })),
}));

import { sendIncidentReport } from "../mail-actions";
import { getCurrentOperator } from "@/features/auth/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendGraphMail } from "@/lib/microsoft/sendmail";
import {
  assignDocNumber,
  uploadAndLinkReportFile,
} from "../sharepoint-register";
import { renderIncidentReportPdf } from "@/lib/pdf/incident-report-pdf";
import { logActivity } from "@/features/worklog/log";

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.MAIL_DRY_RUN;
});

const REPORT_ID = crypto.randomUUID();

const APPROVED_REPORT = {
  id: REPORT_ID,
  title: "전산파일 오류 건",
  status: "approved",
  author_email: "me@x.com",
  author_name: "나",
  recipient_university: "건국대학교",
  draft_date: "2026-06-01",
  approver_name: null,
  director_name: null,
  director_email: null,
  team_approved_at: null,
  ceo_name: null,
  doc_number: null,
  apology: null,
  gyeongwi: null,
  cause: null,
  handling: null,
  prevention: null,
};

/**
 * 체이닝 가능한 supabase admin mock 빌더.
 * - from("incident_reports").select().eq().maybeSingle() → report
 * - from("incident_reports").update().eq().select().single() → updated
 * - from("operators").select().eq().maybeSingle() → { id }
 * - from("incident_report_mail_sends").insert() → 캡처
 */
function buildAdminMock(report: Record<string, unknown> | null) {
  const inserts: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      if (table === "incident_reports") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: report }) }),
          }),
          update: (patch: Record<string, unknown>) => {
            updates.push(patch);
            return {
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: report ? { ...report, ...patch } : null,
                  }),
                }),
              }),
            };
          },
        };
      }
      if (table === "operators") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: { id: "op-1" } }) }),
          }),
        };
      }
      if (table === "incident_report_mail_sends") {
        return {
          insert: async (row: Record<string, unknown>) => {
            inserts.push(row);
            return { data: null, error: null };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
  return { client, inserts, updates };
}

describe("sendIncidentReport", () => {
  it("비로그인 → 에러", async () => {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const r = await sendIncidentReport({
      id: "22222222-2222-2222-2222-222222222222",
      to_email: "a@b.com",
      subject: "제목",
      body: "본문",
    });
    expect(r).toEqual({ ok: false, error: "로그인이 필요합니다." });
  });

  it("필수값 누락(수신/제목/본문) → 검증 에러", async () => {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "me@x.com",
      displayName: "나",
      permission: "member",
    });
    const r = await sendIncidentReport({
      id: "22222222-2222-2222-2222-222222222222",
      to_email: "",
    });
    expect(r.ok).toBe(false);
  });

  it("승인 완료가 아니면 발송 불가", async () => {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "me@x.com",
      displayName: "나",
      permission: "member",
    });
    const { client } = buildAdminMock({ ...APPROVED_REPORT, status: "draft" });
    (createAdminClient as ReturnType<typeof vi.fn>).mockReturnValue(client);
    const r = await sendIncidentReport({
      id: APPROVED_REPORT.id,
      to_email: "a@b.com",
      subject: "제목",
      body: "본문",
    });
    expect(r).toEqual({
      ok: false,
      error: "승인 완료된 경위서만 발송할 수 있습니다.",
    });
  });

  it("DRY_RUN → 실제 발송 없이 이력 dry_run + report sent", async () => {
    process.env.MAIL_DRY_RUN = "true";
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "me@x.com",
      displayName: "나",
      permission: "member",
    });
    const { client, inserts, updates } = buildAdminMock(APPROVED_REPORT);
    (createAdminClient as ReturnType<typeof vi.fn>).mockReturnValue(client);

    const r = await sendIncidentReport({
      id: APPROVED_REPORT.id,
      to_email: "a@b.com",
      cc_emails: ["c@d.com"],
      subject: "제목",
      body: "본문",
    });

    expect(r.ok).toBe(true);
    expect(sendGraphMail).not.toHaveBeenCalled();
    // 수신자 1행만 이력 적재(CC는 메일헤더), report.recipient_emails = [to, ...cc]
    expect(inserts).toHaveLength(1);
    expect(inserts.every((row) => row.status === "dry_run")).toBe(true);
    const done = updates.find((u) => "status" in u);
    expect(done?.status).toBe("sent");
    expect(done?.recipient_emails).toEqual(["a@b.com", "c@d.com"]);
  });

  it("비-DRY_RUN + 미발번 → assignDocNumber로 채번 후 업로드+F링크 반영", async () => {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "me@x.com",
      displayName: "나",
      permission: "member",
    });
    (sendGraphMail as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      messageId: "msg-1",
    });
    // rep.doc_number === null
    const { client, updates } = buildAdminMock(APPROVED_REPORT);
    (createAdminClient as ReturnType<typeof vi.fn>).mockReturnValue(client);

    const r = await sendIncidentReport({
      id: APPROVED_REPORT.id,
      to_email: "a@b.com",
      subject: "제목",
      body: "본문",
    });

    expect(r.ok).toBe(true);
    expect(assignDocNumber).toHaveBeenCalledTimes(1);
    expect(uploadAndLinkReportFile).toHaveBeenCalledTimes(1);
    // uploadAndLinkReportFile는 채번된 docNumber로 호출
    const upArgs = (uploadAndLinkReportFile as ReturnType<typeof vi.fn>).mock
      .calls[0];
    expect(upArgs[1]).toBe("운영2606-0202");
    const done = updates.find((u) => "doc_number" in u);
    expect(done?.doc_number).toBe("운영2606-0202");
    expect(done?.sharepoint_url).toBe("https://sp/x.docx");
  });

  it("비-DRY_RUN + 이미 발번 → assignDocNumber 미호출, 그 번호로 업로드", async () => {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "me@x.com",
      displayName: "나",
      permission: "member",
    });
    (sendGraphMail as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      messageId: "msg-1",
    });
    const { client, updates } = buildAdminMock({
      ...APPROVED_REPORT,
      doc_number: "운영2606-0101",
    });
    (createAdminClient as ReturnType<typeof vi.fn>).mockReturnValue(client);

    const r = await sendIncidentReport({
      id: APPROVED_REPORT.id,
      to_email: "a@b.com",
      subject: "제목",
      body: "본문",
    });

    expect(r.ok).toBe(true);
    expect(assignDocNumber).not.toHaveBeenCalled();
    expect(uploadAndLinkReportFile).toHaveBeenCalledTimes(1);
    const upArgs = (uploadAndLinkReportFile as ReturnType<typeof vi.fn>).mock
      .calls[0];
    expect(upArgs[1]).toBe("운영2606-0101");
    const done = updates.find((u) => "doc_number" in u);
    expect(done?.doc_number).toBe("운영2606-0101");
    expect(done?.sharepoint_url).toBe("https://sp/x.docx");
  });

  it("대장 F링크 갱신 실패는 업무활동로그에 남긴다 (조용히 성공 처리 금지)", async () => {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "me@x.com",
      displayName: "나",
      permission: "member",
    });
    (sendGraphMail as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      messageId: "msg-1",
    });
    (uploadAndLinkReportFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { sharepointUrl: "https://sp/x.docx", ledgerLinked: false },
    );
    const { client } = buildAdminMock({
      ...APPROVED_REPORT,
      doc_number: "운영2606-0101",
    });
    (createAdminClient as ReturnType<typeof vi.fn>).mockReturnValue(client);

    const r = await sendIncidentReport({
      id: APPROVED_REPORT.id,
      to_email: "a@b.com",
      subject: "제목",
      body: "본문",
    });

    expect(r.ok).toBe(true); // 메일은 나갔다 — 발송 자체를 실패시키지 않는다
    const logArgs = (logActivity as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(logArgs.msg).toContain("공문관리대장 미기입");
  });
});

/**
 * 화면(사고 담당자 + 라이브 결재라인)과 문서가 갈라지던 문제.
 * 문서는 저장 스냅샷을 쓰는데 화면·공문관리대장은 라이브라, 보낸 공문에
 * 엉뚱한 담당자와 빈 결재라인이 찍혔다. 발송 시점에 스냅샷을 확정한다.
 */
describe("sendIncidentReport — 발송 직전 스냅샷 확정", () => {
  const me = {
    email: "me@x.com",
    displayName: "나",
    permission: "admin" as const,
  };

  // 사고와 연결된 경위서 — 담당자 스냅샷은 사고의 assignee에서 온다.
  const LINKED = { ...APPROVED_REPORT, incident_id: "inc-1" };

  async function send(report: Record<string, unknown> & { id: string } = LINKED) {
    (getCurrentOperator as ReturnType<typeof vi.fn>).mockResolvedValue(me);
    const built = buildAdminMock(report);
    (createAdminClient as ReturnType<typeof vi.fn>).mockReturnValue(
      built.client,
    );
    process.env.MAIL_DRY_RUN = "true";
    const r = await sendIncidentReport({
      id: report.id,
      to_email: "a@b.com",
      subject: "제목",
      body: "본문",
    });
    return { r, ...built };
  }

  it("사고 담당자와 (빈) 결재라인을 지금 조직 기준으로 채워 DB에 확정한다", async () => {
    const { updates } = await send();
    const snapshot = updates.find((u) => "author_name" in u);
    expect(snapshot).toMatchObject({
      author_name: "김지현",
      author_email: "kjh@x.com",
      approver_name: "송영신",
      approver_role: "팀장",
      director_name: "허승철",
      director_role: "부장",
      ceo_name: "이이화",
      ceo_role: "이사",
    });
  });

  it("결재라인은 저장값(실제 승인한 사람)을 지키고, 빈 칸만 지금 조직으로 채운다", async () => {
    const { updates } = await send({
      ...LINKED,
      approver_name: "박팀장",
      approver_role: "팀장",
      director_name: "김부장",
      director_role: "부장",
    });
    const snapshot = updates.find((u) => "author_name" in u);
    expect(snapshot).toMatchObject({
      approver_name: "박팀장",
      director_name: "김부장",
      ceo_name: "이이화",
    });
    const pdfArg = (renderIncidentReportPdf as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as Record<string, unknown>;
    expect(pdfArg).toMatchObject({ approverName: "박팀장", directorName: "김부장" });
  });

  it("확정한 값으로 문서를 만든다 — 저장 스냅샷과 문서가 어긋나지 않게", async () => {
    await send();
    const pdfArg = (renderIncidentReportPdf as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as Record<string, unknown>;
    expect(pdfArg).toMatchObject({
      authorName: "김지현",
      authorPhone: "02-2013-0605",
      approverName: "송영신",
      approverRole: "팀장",
      directorName: "허승철",
      ceoName: "이이화",
    });
  });
});
