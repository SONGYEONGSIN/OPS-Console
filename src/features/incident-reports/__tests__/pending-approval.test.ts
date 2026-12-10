import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockCreateClient, mockResult, eqCalls, orCalls } = vi.hoisted(() => {
  const mockResult = vi.fn();
  const eqCalls: Array<[string, unknown]> = [];
  const orCalls: string[] = [];

  const builder: Record<string, unknown> = {};
  builder.select = () => builder;
  builder.eq = (col: string, val: unknown) => {
    eqCalls.push([col, val]);
    return builder;
  };
  builder.or = (filter: string) => {
    orCalls.push(filter);
    return builder;
  };
  builder.then = (onFulfilled: (v: unknown) => unknown) =>
    Promise.resolve(mockResult()).then(onFulfilled);

  const mockCreateClient = vi.fn(async () => ({
    from: () => builder,
  }));
  return { mockCreateClient, mockResult, eqCalls, orCalls };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

import { incidentIdsWithPendingApprovalFor } from "../queries";

describe("incidentIdsWithPendingApprovalFor", () => {
  beforeEach(() => {
    mockResult.mockReset();
    eqCalls.length = 0;
    orCalls.length = 0;
  });

  it("빈 approverEmail → 빈 배열 (DB 미조회)", async () => {
    const r = await incidentIdsWithPendingApprovalFor("");
    expect(r).toEqual([]);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("내가 팀장인 팀장 대기 + 내가 부장인 부장 대기를 함께 찾는다", async () => {
    mockResult.mockReturnValue({
      data: [
        { incident_id: "a" },
        { incident_id: "b" },
      ],
      error: null,
    });
    const r = await incidentIdsWithPendingApprovalFor("lead@example.com");
    expect(r).toEqual(["a", "b"]);
    expect(orCalls).toEqual([
      'and(status.eq.pending_approval,approver_email.eq."lead@example.com"),' +
        'and(status.eq.pending_director,director_email.eq."lead@example.com")',
    ]);
  });

  it("incident_id null 행은 제외", async () => {
    mockResult.mockReturnValue({
      data: [{ incident_id: null }, { incident_id: "c" }],
      error: null,
    });
    const r = await incidentIdsWithPendingApprovalFor("lead@example.com");
    expect(r).toEqual(["c"]);
  });

  it("data 없음 → 빈 배열", async () => {
    mockResult.mockReturnValue({ data: null, error: null });
    const r = await incidentIdsWithPendingApprovalFor("lead@example.com");
    expect(r).toEqual([]);
  });
});
