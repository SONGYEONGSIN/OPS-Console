import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockGetCurrentOperator,
  mockResolveApprovalChain,
  mockSelectMaybeSingle,
  mockOperatorRow,
  mockAssignDocNumber,
  mockAdminMaybeSingle,
  mockAdminUpdateResult,
  mockAdminInsertResult,
  adminUpdatePatches,
  adminInsertPayloads,
  mockLogActivity,
  mockSendApprovalNotice,
} = vi.hoisted(() => ({
  mockLogActivity: vi.fn(),
  mockSendApprovalNotice: vi.fn(),
  mockGetCurrentOperator: vi.fn(),
  mockResolveApprovalChain: vi.fn(),
  mockSelectMaybeSingle: vi.fn(),
  mockOperatorRow: vi.fn(),
  mockAssignDocNumber: vi.fn(),
  mockAdminMaybeSingle: vi.fn(),
  mockAdminUpdateResult: vi.fn(),
  mockAdminInsertResult: vi.fn(),
  adminUpdatePatches: [] as unknown[],
  adminInsertPayloads: [] as unknown[],
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/auth/queries", () => ({
  getCurrentOperator: mockGetCurrentOperator,
}));
vi.mock("@/features/worklog/log", () => ({ logActivity: mockLogActivity }));
vi.mock("../queries", () => ({
  resolveApprovalChain: mockResolveApprovalChain,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    // operators 는 생성 권한 판정(canCreateReport) 몫 — 나머지 읽기 순서와 섞이지 않게 따로 둔다.
    from: (table: string) =>
      table === "operators"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve(mockOperatorRow()),
              }),
            }),
          }
        : {
            select: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve(mockSelectMaybeSingle()),
              }),
            }),
          },
  })),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve(mockAdminMaybeSingle()),
        }),
      }),
      insert: (payload: unknown) => {
        adminInsertPayloads.push(payload);
        return {
          select: () => ({
            single: () => Promise.resolve(mockAdminInsertResult()),
          }),
        };
      },
      // update().eq() 는 그대로 await 되거나(발번), .in().select().single() 로 이어진다(상태 전이).
      update: (patch: unknown) => {
        adminUpdatePatches.push(patch);
        return {
          eq: () =>
            Object.assign(Promise.resolve({ data: null, error: null }), {
              in: () => {
                return {
                  select: () => ({
                    single: () => Promise.resolve(mockAdminUpdateResult()),
                  }),
                };
              },
            }),
        };
      },
    }),
  })),
}));
vi.mock("../approval-notify", () => ({
  sendApprovalNotice: mockSendApprovalNotice,
}));
vi.mock("../sharepoint-register", () => ({
  assignDocNumber: mockAssignDocNumber,
}));

import {
  createIncidentReport,
  submitForApproval,
  approveIncidentReport,
  rejectIncidentReport,
  revokeApproval,
  revokeSend,
  issueIncidentReportDocNumber,
} from "../actions";

const meOperator = {
  email: "me@jinhakapply.com",
  displayName: "나",
  permission: "member",
};

const approverChain = {
  author: { name: "나", email: meOperator.email },
  approver: { name: "팀장", email: "lead@jinhakapply.com" },
  director: { name: "본부장" },
  ceo: { name: "사장" },
};

const baseRow = {
  id: "11111111-1111-1111-1111-111111111111",
  incident_id: null,
  recipient_university: "건국대학교(서울)",
  title: "결제 오류 경위서",
  status: "draft",
  approver_email: "lead@jinhakapply.com",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockSendApprovalNotice.mockResolvedValue({ status: "sent" });
  mockOperatorRow.mockReturnValue({
    data: { permission: "member", status: "active" },
    error: null,
  });
  adminUpdatePatches.length = 0;
  adminInsertPayloads.length = 0;
});

describe("createIncidentReport", () => {
  const SAMPLE_INCIDENT_ID = crypto.randomUUID();

  it("비로그인 → 에러", async () => {
    mockGetCurrentOperator.mockResolvedValue(null);
    const r = await createIncidentReport({
      incident_id: SAMPLE_INCIDENT_ID,
      recipient_university: "건국대",
      title: "t",
    });
    expect(r).toEqual({ ok: false, error: "로그인이 필요합니다." });
  });

  it("정상 입력 → author=me + approval chain snapshot + apology 기본", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockResolveApprovalChain.mockResolvedValue(approverChain);
    // incident_id prefill 조회 (incidents maybeSingle) — 연결 사고 미발견으로 입력값 그대로 사용
    mockSelectMaybeSingle.mockReturnValue({ data: null, error: null });
    mockAdminInsertResult.mockReturnValue({ data: baseRow, error: null });

    const r = await createIncidentReport({
      incident_id: SAMPLE_INCIDENT_ID,
      recipient_university: "건국대학교(서울)",
      title: "결제 오류 경위서",
    });
    expect(r.ok).toBe(true);
    const payload = adminInsertPayloads[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      author_email: meOperator.email,
      author_name: meOperator.displayName,
      approver_email: "lead@jinhakapply.com",
      approver_name: "팀장",
      director_name: "본부장",
      ceo_name: "사장",
      status: "draft",
    });
    expect(payload.apology).toContain("건국대학교(서울)");
  });

  it("incident_id 만 입력 + 사고 발견 → 수신대학·제목·4섹션 사고에서 파생", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockResolveApprovalChain.mockResolvedValue(approverChain);
    mockSelectMaybeSingle.mockReturnValue({
      data: {
        university_name: "조선대학교",
        title: "원서 작성페이지 오류",
        cause_summary: "경위 내용",
        root_cause: "원인 내용",
        resolution: "처리 내용",
        prevention: "대책 내용",
      },
      error: null,
    });
    mockAdminInsertResult.mockReturnValue({ data: baseRow, error: null });

    const r = await createIncidentReport({ incident_id: SAMPLE_INCIDENT_ID });
    expect(r.ok).toBe(true);
    const payload = adminInsertPayloads[0] as Record<string, unknown>;
    expect(payload.recipient_university).toBe("조선대학교");
    expect(payload.title).toBe("원서 작성페이지 오류");
    expect(payload.gyeongwi).toBe("경위 내용");
    expect(payload.prevention).toBe("대책 내용");
  });

  it("결재라인은 작성자가 아니라 연결 사고의 담당자 기준으로 계산한다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockResolveApprovalChain.mockResolvedValue(approverChain);
    mockSelectMaybeSingle.mockReturnValue({
      data: {
        university_name: "조선대학교",
        title: "원서 작성페이지 오류",
        cause_summary: null,
        root_cause: null,
        resolution: null,
        prevention: null,
        assignee_email: "duty@jinhakapply.com",
      },
      error: null,
    });
    mockAdminInsertResult.mockReturnValue({ data: baseRow, error: null });

    const r = await createIncidentReport({ incident_id: SAMPLE_INCIDENT_ID });
    expect(r.ok).toBe(true);
    // 담당자가 운영자 목록에 없으면 작성자 기준 — 두 번째 인자
    expect(mockResolveApprovalChain).toHaveBeenCalledWith(
      "duty@jinhakapply.com",
      meOperator.email,
    );
    // 작성자 칸은 그대로 작성자 — 제출·발송 권한 판정에 쓰인다
    const payload = adminInsertPayloads[0] as Record<string, unknown>;
    expect(payload.author_email).toBe(meOperator.email);
  });

  it("사고에 담당자가 없으면 작성자 기준(화면·PDF 와 같은 폴백)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockResolveApprovalChain.mockResolvedValue(approverChain);
    mockSelectMaybeSingle.mockReturnValue({
      data: {
        university_name: "조선대학교",
        title: "원서 작성페이지 오류",
        cause_summary: null,
        root_cause: null,
        resolution: null,
        prevention: null,
        assignee_email: null,
      },
      error: null,
    });
    mockAdminInsertResult.mockReturnValue({ data: baseRow, error: null });

    await createIncidentReport({ incident_id: SAMPLE_INCIDENT_ID });
    expect(mockResolveApprovalChain).toHaveBeenCalledWith(
      meOperator.email,
      meOperator.email,
    );
  });

  it("운영자 조회가 실패해도 경위서는 만든다 — 승인자는 비워 두고 제출 때 다시 계산", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockResolveApprovalChain.mockRejectedValue(new Error("결재선 조회 실패"));
    mockSelectMaybeSingle.mockReturnValue({ data: null, error: null });
    mockAdminInsertResult.mockReturnValue({ data: baseRow, error: null });

    const r = await createIncidentReport({
      incident_id: SAMPLE_INCIDENT_ID,
      recipient_university: "건국대학교(서울)",
      title: "결제 오류 경위서",
    });
    expect(r.ok).toBe(true);
    const payload = adminInsertPayloads[0] as Record<string, unknown>;
    expect(payload.approver_email).toBeNull();
    expect(payload.director_name).toBeNull();
    expect(payload.ceo_name).toBeNull();
  });

  it("사고 미발견 + 수신대학·제목 입력 없음 → ok:false (사고 정보 없음 가드)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValue({ data: null, error: null });
    const r = await createIncidentReport({ incident_id: SAMPLE_INCIDENT_ID });
    expect(r.ok).toBe(false);
  });

  it("incident_id 누락 → zod 실패 (ok:false)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    const r = await createIncidentReport({
      recipient_university: "건국대",
      title: "t",
    });
    expect(r.ok).toBe(false);
  });
});

describe("submitForApproval", () => {
  it("비로그인 → 에러", async () => {
    mockGetCurrentOperator.mockResolvedValue(null);
    const r = await submitForApproval("id-1");
    expect(r).toEqual({ ok: false, error: "로그인이 필요합니다." });
  });

  it("draft → pending_approval 전이", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          author_email: meOperator.email,
          approver_email: "lead@jinhakapply.com",
        },
        error: null,
      })
      .mockReturnValueOnce({
        data: { status: "draft" },
        error: null,
      });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "pending_approval" },
      error: null,
    });
    const r = await submitForApproval(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("pending_approval");
    expect(patch.reject_reason).toBeNull();
  });

  it("승인자가 비어 있으면 생성과 같은 기준(사고 담당자 → 작성자)으로 다시 계산해 저장하고 제출한다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          author_email: meOperator.email,
          approver_email: null,
          incident_id: "inc-1",
        },
        error: null,
      })
      .mockReturnValueOnce({
        data: { assignee_email: "duty@jinhakapply.com" },
        error: null,
      })
      .mockReturnValueOnce({ data: { status: "draft" }, error: null });
    mockResolveApprovalChain.mockResolvedValue({
      author: { name: "담당", email: "duty@jinhakapply.com", phone: null },
      approver: { name: "허승철", email: "h@jinhakapply.com", role: "부장" },
      director: { name: "허승철", email: "h@jinhakapply.com", role: "부장" },
      ceo: { name: "이이화", role: "이사" },
    });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "pending_approval" },
      error: null,
    });

    const r = await submitForApproval(baseRow.id);
    expect(r.ok).toBe(true);
    expect(mockResolveApprovalChain).toHaveBeenCalledWith(
      "duty@jinhakapply.com",
      meOperator.email,
    );
    expect(adminUpdatePatches).toHaveLength(1);
    expect(adminUpdatePatches[0]).toMatchObject({
      status: "pending_approval",
      approver_name: "허승철",
      approver_email: "h@jinhakapply.com",
      approver_role: "부장",
      director_name: "허승철",
      director_email: "h@jinhakapply.com",
      director_role: "부장",
      ceo_name: "이이화",
      ceo_role: "이사",
    });
  });

  it("연결 사고가 없으면 작성자 기준으로 다시 계산한다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          author_email: meOperator.email,
          approver_email: null,
          incident_id: null,
        },
        error: null,
      })
      .mockReturnValueOnce({ data: { status: "draft" }, error: null });
    mockResolveApprovalChain.mockResolvedValue({
      author: { name: "나", email: meOperator.email, phone: null },
      approver: { name: "송영신", email: "y@jinhakapply.com", role: "팀장" },
      director: null,
      ceo: null,
    });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "pending_approval" },
      error: null,
    });

    const r = await submitForApproval(baseRow.id);
    expect(r.ok).toBe(true);
    expect(mockResolveApprovalChain).toHaveBeenCalledWith(
      meOperator.email,
      meOperator.email,
    );
  });

  it("운영자 조회가 실패하면 '불러오지 못했다' 로 돌려주고 아무것도 저장하지 않는다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValueOnce({
      data: {
        author_email: meOperator.email,
        approver_email: null,
        incident_id: null,
      },
      error: null,
    });
    mockResolveApprovalChain.mockRejectedValue(new Error("결재선 조회 실패"));

    const r = await submitForApproval(baseRow.id);
    expect(r).toEqual({
      ok: false,
      error: "결재선을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(adminUpdatePatches).toHaveLength(0);
  });

  it("연결 사고 조회가 실패해도 '불러오지 못했다' — 엉뚱한 기준으로 굳히지 않는다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          author_email: meOperator.email,
          approver_email: null,
          incident_id: "inc-1",
        },
        error: null,
      })
      .mockReturnValueOnce({ data: null, error: { message: "timeout" } });

    const r = await submitForApproval(baseRow.id);
    expect(r).toEqual({
      ok: false,
      error: "결재선을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(mockResolveApprovalChain).not.toHaveBeenCalled();
    expect(adminUpdatePatches).toHaveLength(0);
  });

  it("다시 계산해도 승인자(팀장)가 없으면 제출을 막는다 — 아무도 승인 못 하는 영구 대기 방지", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValue({
      data: {
        author_email: meOperator.email,
        approver_email: null,
        incident_id: null,
      },
      error: null,
    });
    mockResolveApprovalChain.mockResolvedValue({
      author: { name: "나", email: meOperator.email, phone: null },
      approver: null,
      director: null,
      ceo: null,
    });
    const r = await submitForApproval(baseRow.id);
    expect(r).toEqual({
      ok: false,
      error: "결재선의 팀장을 찾지 못했습니다. 관리자에게 문의해 주세요.",
    });
    expect(adminUpdatePatches).toHaveLength(0);
  });

  it("작성자/admin 아님 → 제출 권한 없음", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValue({
      data: { author_email: "other@jinhakapply.com", status: "draft" },
      error: null,
    });
    const r = await submitForApproval(baseRow.id);
    expect(r).toEqual({ ok: false, error: "제출 권한이 없습니다." });
  });

  it("approved 상태에서 제출 시도 → 에러", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          author_email: meOperator.email,
          approver_email: "lead@jinhakapply.com",
        },
        error: null,
      })
      .mockReturnValueOnce({
        data: { status: "approved" },
        error: null,
      });
    const r = await submitForApproval(baseRow.id);
    expect(r.ok).toBe(false);
  });
});

describe("approveIncidentReport", () => {
  it("비로그인 → 에러", async () => {
    mockGetCurrentOperator.mockResolvedValue(null);
    const r = await approveIncidentReport("id-1");
    expect(r).toEqual({ ok: false, error: "로그인이 필요합니다." });
  });

  it("approver 불일치 → 승인 권한 없음", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValue({
      data: {
        status: "pending_approval",
        approver_email: "other@jinhakapply.com",
        title: "t",
      },
      error: null,
    });
    const r = await approveIncidentReport(baseRow.id);
    expect(r).toEqual({ ok: false, error: "승인 권한이 없습니다." });
  });

  it("approver 일치 + pending → approved", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          status: "pending_approval",
          approver_email: meOperator.email,
          title: "t",
        },
        error: null,
      })
      .mockReturnValueOnce({
        data: { status: "pending_approval" },
        error: null,
      });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });
    const r = await approveIncidentReport(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("approved");
    expect(patch.approved_at).toBeDefined();
  });

  it("승인 시 연결 사고의 공유 필드를 경위서 스냅샷으로 동결 복사한다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      // rep 조회 (incident_id 포함)
      .mockReturnValueOnce({
        data: {
          status: "pending_approval",
          approver_email: meOperator.email,
          title: "t",
          incident_id: "inc-1",
        },
        error: null,
      })
      // 연결 사고 조회 (공유 필드)
      .mockReturnValueOnce({
        data: {
          university_name: "조선대학교",
          service_name: "수시모집",
          title: "사고 제목X",
          cause_summary: "경위X",
          root_cause: "원인X",
          handling_rows: [{ time: "09.27", content: "처리X" }],
          resolution: "처리텍스트",
          prevention: "대책X",
        },
        error: null,
      })
      // transition 상태 확인
      .mockReturnValueOnce({
        data: { status: "pending_approval" },
        error: null,
      });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });
    const r = await approveIncidentReport(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("approved");
    expect(patch.recipient_university).toBe("조선대학교");
    expect(patch.service_name).toBe("수시모집");
    expect(patch.title).toBe("사고 제목X");
    expect(patch.gyeongwi).toBe("경위X");
    expect(patch.cause).toBe("원인X");
    expect(patch.prevention).toBe("대책X");
    expect(patch.handling_rows).toEqual([{ time: "09.27", content: "처리X" }]);
  });
});

describe("rejectIncidentReport", () => {
  it("approver 일치 + pending → rejected + reason", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          status: "pending_approval",
          approver_email: meOperator.email,
          title: "t",
        },
        error: null,
      })
      .mockReturnValueOnce({
        data: { status: "pending_approval" },
        error: null,
      });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "rejected" },
      error: null,
    });
    const r = await rejectIncidentReport(baseRow.id, "내용 보완 필요");
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("rejected");
    expect(patch.reject_reason).toBe("내용 보완 필요");
  });

  it("approver 불일치 → 반려 권한 없음", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValue({
      data: {
        status: "pending_approval",
        approver_email: "other@jinhakapply.com",
        title: "t",
      },
      error: null,
    });
    const r = await rejectIncidentReport(baseRow.id, "x");
    expect(r).toEqual({ ok: false, error: "반려 권한이 없습니다." });
  });
});

describe("revokeApproval", () => {
  it("승인자/admin 아님 → 승인 취소 권한 없음", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle.mockReturnValue({
      data: { approver_email: "other@jinhakapply.com", title: "t" },
      error: null,
    });
    const r = await revokeApproval(baseRow.id);
    expect(r).toEqual({ ok: false, error: "승인 취소 권한이 없습니다." });
  });

  it("승인자 일치 + approved → draft (approved_at 초기화)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: { approver_email: meOperator.email, title: "t" },
        error: null,
      })
      .mockReturnValueOnce({ data: { status: "approved" }, error: null });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "draft" },
      error: null,
    });
    const r = await revokeApproval(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("draft");
    expect(patch.approved_at).toBeNull();
  });
});

describe("revokeSend", () => {
  const adminOperator = { ...meOperator, permission: "admin" };

  it("admin 아님 → 발송 취소 권한 없음 (select 안 함)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator); // member
    const r = await revokeSend(baseRow.id);
    expect(r).toEqual({ ok: false, error: "발송 취소는 관리자만 가능합니다." });
  });

  it("admin + sent → approved", async () => {
    mockGetCurrentOperator.mockResolvedValue(adminOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { title: "t" }, error: null })
      .mockReturnValueOnce({ data: { status: "sent" }, error: null });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });
    const r = await revokeSend(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("approved");
  });

  it("admin + sent 아님(approved) → 취소 불가", async () => {
    mockGetCurrentOperator.mockResolvedValue(adminOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { title: "t" }, error: null })
      .mockReturnValueOnce({ data: { status: "approved" }, error: null });
    const r = await revokeSend(baseRow.id);
    expect(r).toEqual({
      ok: false,
      error: "발송 취소할 수 없는 상태입니다.",
    });
  });
});

describe("issueIncidentReportDocNumber", () => {
  const approvedRep = {
    id: baseRow.id,
    status: "approved",
    doc_number: null,
    recipient_university: "건국대학교",
    title: "전산파일 오류 건",
    author_name: "나",
    author_email: meOperator.email,
    draft_date: "2026-06-02",
    handling_rows: [],
  };

  it("비로그인 → 에러", async () => {
    mockGetCurrentOperator.mockResolvedValue(null);
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r).toEqual({ ok: false, error: "로그인이 필요합니다." });
  });

  it("이미 doc_number 있으면 그 번호 반환 + 채번 안 함 (멱등)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockAdminMaybeSingle.mockResolvedValue({
      data: { ...approvedRep, doc_number: "운영2606-0205" },
    });
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r).toEqual({ ok: true, docNumber: "운영2606-0205" });
    expect(mockAssignDocNumber).not.toHaveBeenCalled();
    expect(adminUpdatePatches).toHaveLength(0);
  });

  it("status≠approved → docNumber:null + 채번 안 함 (no-op)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockAdminMaybeSingle.mockResolvedValue({
      data: { ...approvedRep, status: "draft" },
    });
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r).toEqual({ ok: true, docNumber: null });
    expect(mockAssignDocNumber).not.toHaveBeenCalled();
  });

  it("approved + 미발번 → assignDocNumber 호출 + doc_number update + 반환", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockAdminMaybeSingle.mockResolvedValue({ data: approvedRep });
    mockAssignDocNumber.mockResolvedValue({ docNumber: "운영2606-0202" });
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r).toEqual({ ok: true, docNumber: "운영2606-0202" });
    expect(mockAssignDocNumber).toHaveBeenCalledTimes(1);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.doc_number).toBe("운영2606-0202");
  });

  it("sent + 미발번(과거 누락) → 복구 채번(assignDocNumber 호출)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockAdminMaybeSingle.mockResolvedValue({
      data: { ...approvedRep, status: "sent" },
    });
    mockAssignDocNumber.mockResolvedValue({ docNumber: "운영2606-1001" });
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r).toEqual({ ok: true, docNumber: "운영2606-1001" });
    expect(mockAssignDocNumber).toHaveBeenCalledTimes(1);
  });

  it("경위서 미발견 → 에러", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockAdminMaybeSingle.mockResolvedValue({ data: null });
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r.ok).toBe(false);
  });

  it("approved + cfg 없음(assignDocNumber null) → docNumber:null", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockAdminMaybeSingle.mockResolvedValue({ data: approvedRep });
    mockAssignDocNumber.mockResolvedValue(null);
    const r = await issueIncidentReportDocNumber(baseRow.id);
    expect(r).toEqual({ ok: true, docNumber: null });
    expect(adminUpdatePatches).toHaveLength(0);
  });
});

describe("2단계 승인 — 팀장 → 부장", () => {
  const LEAD = "lead@jinhakapply.com";
  const DIRECTOR = "director@jinhakapply.com";

  /** rep 조회 → transition 상태 확인 순서로 읽힌다(연결 사고 없음). */
  function readsAs(rep: Record<string, unknown>) {
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { title: "t", ...rep }, error: null })
      .mockReturnValueOnce({ data: { status: rep.status }, error: null });
  }

  it("팀장 승인 + 부장이 따로 있으면 부장 승인 대기로 넘긴다(동결 없음)", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    readsAs({ status: "pending_approval", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "pending_director" },
      error: null,
    });
    const r = await approveIncidentReport(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("pending_director");
    expect(patch).not.toHaveProperty("approved_at");
    expect(mockLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "팀장 승인 — 부장 승인 대기" }),
    );
  });

  it("팀장이 부장을 겸하면 한 번으로 최종 승인", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_approval", approver_email: DIRECTOR, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });
    await approveIncidentReport(baseRow.id);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("approved");
    expect(patch.approved_at).toBeDefined();
    expect(mockLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "최종 승인" }),
    );
  });

  it("부장 메일이 없으면 바로 승인하고 사정을 로그에 남긴다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    readsAs({ status: "pending_approval", approver_email: LEAD, director_email: null });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });
    await approveIncidentReport(baseRow.id);
    expect((adminUpdatePatches[0] as Record<string, unknown>).status).toBe("approved");
    expect(mockLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "팀장 승인 — 부장 미지정으로 바로 승인" }),
    );
  });

  it("부장 승인 대기 + 내가 부장 → 최종 승인", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_director", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });
    const r = await approveIncidentReport(baseRow.id);
    expect(r.ok).toBe(true);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(patch.status).toBe("approved");
    expect(patch.approved_at).toBeDefined();
  });

  it("부장 승인 대기에서 팀장은 승인할 수 없다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    mockSelectMaybeSingle.mockReturnValue({
      data: { status: "pending_director", approver_email: LEAD, director_email: DIRECTOR, title: "t" },
      error: null,
    });
    const r = await approveIncidentReport(baseRow.id);
    expect(r).toEqual({ ok: false, error: "승인 권한이 없습니다." });
    expect(adminUpdatePatches).toHaveLength(0);
  });

  it("부장 승인 대기 + 내가 부장 → 반려하면 작성자에게(rejected)", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_director", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "rejected" },
      error: null,
    });
    const r = await rejectIncidentReport(baseRow.id, "보완");
    expect(r.ok).toBe(true);
    expect((adminUpdatePatches[0] as Record<string, unknown>).status).toBe("rejected");
  });

  it("부장 승인 대기에서 팀장은 반려할 수 없다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    mockSelectMaybeSingle.mockReturnValue({
      data: { status: "pending_director", approver_email: LEAD, director_email: DIRECTOR, title: "t" },
      error: null,
    });
    const r = await rejectIncidentReport(baseRow.id, "x");
    expect(r).toEqual({ ok: false, error: "반려 권한이 없습니다." });
  });

  it("부장도 승인을 취소할 수 있다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: { approver_email: LEAD, director_email: DIRECTOR, title: "t" },
        error: null,
      })
      .mockReturnValueOnce({ data: { status: "approved" }, error: null });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "draft" },
      error: null,
    });
    const r = await revokeApproval(baseRow.id);
    expect(r.ok).toBe(true);
  });
});

describe("승인 알림 메일", () => {
  const LEAD = "lead@jinhakapply.com";
  const DIRECTOR = "director@jinhakapply.com";
  /** 전이 결과 행 — 메일 받는 사람·본문은 이 행에서 읽는다. */
  const row = {
    ...baseRow,
    author_email: meOperator.email,
    author_name: "나",
    approver_email: LEAD,
    approver_name: "팀장",
    director_email: DIRECTOR,
    director_name: "부장",
  };
  const report = { title: row.title, university: row.recipient_university, authorName: "나" };

  function readsAs(rep: Record<string, unknown>) {
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { title: "t", ...rep }, error: null })
      .mockReturnValueOnce({ data: { status: rep.status }, error: null });
  }

  it("승인 요청 → 팀장에게(요청자 메일함)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { author_email: meOperator.email, approver_email: LEAD }, error: null })
      .mockReturnValueOnce({ data: { status: "draft" }, error: null });
    mockAdminUpdateResult.mockReturnValue({ data: { ...row, status: "pending_approval" }, error: null });

    await submitForApproval(row.id);

    expect(mockSendApprovalNotice).toHaveBeenCalledWith({
      kind: "request",
      senderEmail: meOperator.email,
      to: { email: LEAD, name: "팀장" },
      report,
    });
  });

  it("팀장 승인 → 부장에게 부장 승인 요청", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    readsAs({ status: "pending_approval", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...row, status: "pending_director" }, error: null });

    await approveIncidentReport(row.id);

    expect(mockSendApprovalNotice).toHaveBeenCalledWith({
      kind: "director-request",
      senderEmail: LEAD,
      to: { email: DIRECTOR, name: "부장" },
      report,
    });
  });

  it("최종 승인 → 작성자에게 승인 완료", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_director", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...row, status: "approved" }, error: null });

    await approveIncidentReport(row.id);

    expect(mockSendApprovalNotice).toHaveBeenCalledWith({
      kind: "approved",
      senderEmail: DIRECTOR,
      to: { email: meOperator.email, name: "나" },
      report,
    });
  });

  it("반려 → 작성자에게 사유와 함께", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_director", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...row, status: "rejected" }, error: null });

    await rejectIncidentReport(row.id, "보완 필요");

    expect(mockSendApprovalNotice).toHaveBeenCalledWith({
      kind: "rejected",
      senderEmail: DIRECTOR,
      to: { email: meOperator.email, name: "나" },
      report,
      reason: "보완 필요",
    });
  });

  it("메일이 실패해도 승인은 그대로이고 로그에 실패를 덧붙인다", async () => {
    mockSendApprovalNotice.mockResolvedValue({ status: "failed", error: "x" });
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_director", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...row, status: "approved" }, error: null });

    const r = await approveIncidentReport(row.id);

    expect(r.ok).toBe(true);
    expect(mockLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "최종 승인 (알림 메일 실패: x)" }),
    );
  });

  it("전이가 실패하면 메일을 보내지 않는다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    mockSelectMaybeSingle.mockReturnValue({
      data: { status: "pending_director", approver_email: LEAD, director_email: DIRECTOR, title: "t" },
      error: null,
    });
    await approveIncidentReport(row.id);
    expect(mockSendApprovalNotice).not.toHaveBeenCalled();
  });
});

describe("리뷰 반영 — 부장 메일이 빈 결재선", () => {
  const LEAD = "lead@jinhakapply.com";
  const DIRECTOR = "director@jinhakapply.com";

  it("부장 이름은 있는데 메일이 없으면(배포 전 생성) 제출 때 결재선을 다시 계산한다", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: {
          author_email: meOperator.email,
          approver_email: LEAD,
          director_name: "허승철",
          director_email: null,
          incident_id: null,
        },
        error: null,
      })
      .mockReturnValueOnce({ data: { status: "draft" }, error: null });
    mockResolveApprovalChain.mockResolvedValue({
      author: { name: "나", email: meOperator.email, phone: null },
      approver: { name: "팀장", email: LEAD, role: "팀장" },
      director: { name: "허승철", email: DIRECTOR, role: "부장" },
      ceo: null,
    });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "pending_approval" },
      error: null,
    });

    const r = await submitForApproval(baseRow.id);

    expect(r.ok).toBe(true);
    expect(adminUpdatePatches[0]).toMatchObject({
      status: "pending_approval",
      director_email: DIRECTOR,
    });
  });

  it("부장이 비활성이면 부장 대기로 보내지 않고 바로 승인한다(아무도 승인 못 하는 대기 방지)", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    mockOperatorRow.mockReturnValue({ data: { status: "inactive" }, error: null });
    mockSelectMaybeSingle
      .mockReturnValueOnce({
        data: { status: "pending_approval", approver_email: LEAD, director_email: DIRECTOR, title: "t" },
        error: null,
      })
      .mockReturnValueOnce({ data: { status: "pending_approval" }, error: null });
    mockAdminUpdateResult.mockReturnValue({
      data: { ...baseRow, status: "approved" },
      error: null,
    });

    await approveIncidentReport(baseRow.id);

    expect((adminUpdatePatches[0] as Record<string, unknown>).status).toBe("approved");
    expect(mockLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "팀장 승인 — 부장 비활성으로 바로 승인" }),
    );
  });
});

describe("팀장 승인 시각(team_approved_at)", () => {
  const LEAD = "lead@jinhakapply.com";
  const DIRECTOR = "director@jinhakapply.com";
  function readsAs(rep: Record<string, unknown>) {
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { title: "t", ...rep }, error: null })
      .mockReturnValueOnce({ data: { status: rep.status }, error: null });
  }

  it("팀장 승인 → 부장 대기로 넘길 때 시각을 남긴다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    readsAs({ status: "pending_approval", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...baseRow, status: "pending_director" }, error: null });
    await approveIncidentReport(baseRow.id);
    expect(typeof (adminUpdatePatches[0] as Record<string, unknown>).team_approved_at).toBe("string");
  });

  it("팀장 한 번으로 최종 승인해도 팀장 승인 시각을 남긴다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_approval", approver_email: DIRECTOR, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...baseRow, status: "approved" }, error: null });
    await approveIncidentReport(baseRow.id);
    const patch = adminUpdatePatches[0] as Record<string, unknown>;
    expect(typeof patch.team_approved_at).toBe("string");
    expect(typeof patch.approved_at).toBe("string");
  });

  it("부장 최종 승인은 팀장 승인 시각을 덮지 않는다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: DIRECTOR });
    readsAs({ status: "pending_director", approver_email: LEAD, director_email: DIRECTOR });
    mockAdminUpdateResult.mockReturnValue({ data: { ...baseRow, status: "approved" }, error: null });
    await approveIncidentReport(baseRow.id);
    expect(adminUpdatePatches[0]).not.toHaveProperty("team_approved_at");
  });

  it("다시 요청하면 팀장 승인 시각을 비운다(팀장부터 다시)", async () => {
    mockGetCurrentOperator.mockResolvedValue(meOperator);
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { author_email: meOperator.email, approver_email: LEAD }, error: null })
      .mockReturnValueOnce({ data: { status: "rejected" }, error: null });
    mockAdminUpdateResult.mockReturnValue({ data: { ...baseRow, status: "pending_approval" }, error: null });
    await submitForApproval(baseRow.id);
    expect((adminUpdatePatches[0] as Record<string, unknown>).team_approved_at).toBeNull();
  });

  it("승인 취소도 팀장 승인 시각을 비운다", async () => {
    mockGetCurrentOperator.mockResolvedValue({ ...meOperator, email: LEAD });
    mockSelectMaybeSingle
      .mockReturnValueOnce({ data: { approver_email: LEAD, director_email: DIRECTOR, title: "t" }, error: null })
      .mockReturnValueOnce({ data: { status: "approved" }, error: null });
    mockAdminUpdateResult.mockReturnValue({ data: { ...baseRow, status: "draft" }, error: null });
    await revokeApproval(baseRow.id);
    expect((adminUpdatePatches[0] as Record<string, unknown>).team_approved_at).toBeNull();
  });
});
