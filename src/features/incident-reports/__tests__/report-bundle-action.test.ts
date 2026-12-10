import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockGetCurrentOperator,
  mockGetByIncidentId,
  mockListRecipientCandidates,
  mockResolveApprovalChain,
} = vi.hoisted(() => ({
  mockGetCurrentOperator: vi.fn(),
  mockGetByIncidentId: vi.fn(),
  mockListRecipientCandidates: vi.fn(),
  mockResolveApprovalChain: vi.fn(),
}));

vi.mock("@/features/auth/queries", () => ({
  getCurrentOperator: mockGetCurrentOperator,
}));
vi.mock("../queries", () => ({
  getIncidentReportByIncidentId: mockGetByIncidentId,
  listRecipientCandidates: mockListRecipientCandidates,
  resolveApprovalChain: mockResolveApprovalChain,
}));

import { getIncidentReportBundle } from "../report-bundle-action";

const INCIDENT_ID = crypto.randomUUID();

const sampleReport = {
  id: crypto.randomUUID(),
  incident_id: INCIDENT_ID,
  recipient_university: "건국대학교",
  author_email: "me@x.com",
  approver_email: "l@x.com",
  status: "draft",
};

beforeEach(() => vi.clearAllMocks());

describe("getIncidentReportBundle", () => {
  it("비로그인 → 빈 번들 (isApprover/canSend false)", async () => {
    mockGetCurrentOperator.mockResolvedValue(null);
    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r).toEqual({
      report: null,
      recipients: [],
      approvalChain: null,
      isApprover: false,
      isSigner: false,
      canSend: false,
      isAdmin: false,
    });
    expect(mockGetByIncidentId).not.toHaveBeenCalled();
  });

  it("경위서 없음 → report null, 빈 recipients/chain (isApprover/canSend false)", async () => {
    mockGetCurrentOperator.mockResolvedValue({ email: "me@x.com" });
    mockGetByIncidentId.mockResolvedValue(null);
    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r).toEqual({
      report: null,
      recipients: [],
      approvalChain: null,
      isApprover: false,
      isSigner: false,
      canSend: false,
      isAdmin: false,
    });
    expect(mockListRecipientCandidates).not.toHaveBeenCalled();
    expect(mockResolveApprovalChain).not.toHaveBeenCalled();
  });

  it("경위서 있음 → recipients + chain 로드", async () => {
    mockGetCurrentOperator.mockResolvedValue({ email: "me@x.com" });
    mockGetByIncidentId.mockResolvedValue(sampleReport);
    const recipients = [
      { customer_name: "홍길동", job_title: "팀장", contact_email: "a@b.com" },
    ];
    const chain = {
      author: { name: "나", email: "me@x.com" },
      approver: { name: "팀장", email: "l@x.com" },
      director: { name: "본부장" },
      ceo: { name: "사장" },
    };
    mockListRecipientCandidates.mockResolvedValue(recipients);
    mockResolveApprovalChain.mockResolvedValue(chain);

    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r.report).toEqual(sampleReport);
    expect(r.recipients).toEqual(recipients);
    expect(r.approvalChain).toEqual(chain);
    expect(mockListRecipientCandidates).toHaveBeenCalledWith("건국대학교");
    expect(mockResolveApprovalChain).toHaveBeenCalledWith("me@x.com");
  });

  it("결재선 조회가 실패해도(던짐) 번들은 경위서를 돌려준다 — chain 만 null", async () => {
    mockGetCurrentOperator.mockResolvedValue({ email: "me@x.com" });
    mockGetByIncidentId.mockResolvedValue(sampleReport);
    mockListRecipientCandidates.mockResolvedValue([]);
    mockResolveApprovalChain.mockRejectedValue(new Error("결재선 조회 실패"));
    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r.report).toEqual(sampleReport);
    expect(r.approvalChain).toBeNull();
  });

  it("isApprover: 팀장 승인 대기에서 내가 팀장이면 true", async () => {
    mockGetCurrentOperator.mockResolvedValue({ email: "l@x.com" });
    mockGetByIncidentId.mockResolvedValue({
      ...sampleReport,
      status: "pending_approval",
    });
    mockListRecipientCandidates.mockResolvedValue([]);
    mockResolveApprovalChain.mockResolvedValue(null);
    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r.isApprover).toBe(true);
    expect(r.canSend).toBe(false);
  });

  it("canSend: 작성자(author_email === me.email) 일 때 true", async () => {
    mockGetCurrentOperator.mockResolvedValue({ email: "me@x.com" });
    mockGetByIncidentId.mockResolvedValue(sampleReport);
    mockListRecipientCandidates.mockResolvedValue([]);
    mockResolveApprovalChain.mockResolvedValue(null);
    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r.canSend).toBe(true);
    expect(r.isApprover).toBe(false);
  });

  it("canSend: admin 권한일 때 true (작성자 아님)", async () => {
    mockGetCurrentOperator.mockResolvedValue({
      email: "other@x.com",
      permission: "admin",
    });
    mockGetByIncidentId.mockResolvedValue(sampleReport);
    mockListRecipientCandidates.mockResolvedValue([]);
    mockResolveApprovalChain.mockResolvedValue(null);
    const r = await getIncidentReportBundle(INCIDENT_ID);
    expect(r.canSend).toBe(true);
  });
});

describe("getIncidentReportBundle — 2단계 승인", () => {
  const withStage = (status: string) => ({
    ...sampleReport,
    status,
    approver_email: "l@x.com",
    director_email: "d@x.com",
  });

  it("부장 승인 대기에서는 부장만 isApprover", async () => {
    mockGetByIncidentId.mockResolvedValue(withStage("pending_director"));
    mockListRecipientCandidates.mockResolvedValue([]);
    mockResolveApprovalChain.mockResolvedValue(null);

    mockGetCurrentOperator.mockResolvedValue({ email: "d@x.com" });
    expect((await getIncidentReportBundle(INCIDENT_ID)).isApprover).toBe(true);

    mockGetCurrentOperator.mockResolvedValue({ email: "l@x.com" });
    expect((await getIncidentReportBundle(INCIDENT_ID)).isApprover).toBe(false);
  });

  it("승인완료면 승인자는 아무도 아니고, 팀장·부장은 isSigner(승인 취소)", async () => {
    mockGetByIncidentId.mockResolvedValue(withStage("approved"));
    mockListRecipientCandidates.mockResolvedValue([]);
    mockResolveApprovalChain.mockResolvedValue(null);

    for (const email of ["l@x.com", "d@x.com"]) {
      mockGetCurrentOperator.mockResolvedValue({ email });
      const r = await getIncidentReportBundle(INCIDENT_ID);
      expect(r.isApprover).toBe(false);
      expect(r.isSigner).toBe(true);
    }
  });
});
