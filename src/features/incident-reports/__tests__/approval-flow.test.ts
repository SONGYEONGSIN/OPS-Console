import { describe, it, expect } from "vitest";
import { currentApproverEmail, statusAfterTeamApproval } from "../approval-flow";

const T = "team@x.com";
const D = "director@x.com";

describe("currentApproverEmail — 지금 단계의 승인자", () => {
  it("팀장 승인 대기면 팀장", () => {
    expect(
      currentApproverEmail({ status: "pending_approval", approver_email: T, director_email: D }),
    ).toBe(T);
  });

  it("부장 승인 대기면 부장", () => {
    expect(
      currentApproverEmail({ status: "pending_director", approver_email: T, director_email: D }),
    ).toBe(D);
  });

  it("승인 대기가 아니면 아무도 아니다", () => {
    for (const status of ["draft", "rejected", "approved", "sent"] as const) {
      expect(currentApproverEmail({ status, approver_email: T, director_email: D })).toBeNull();
    }
  });
});

describe("statusAfterTeamApproval — 팀장 승인 뒤 다음 상태", () => {
  it("부장이 다른 사람이면 부장 승인 대기", () => {
    expect(statusAfterTeamApproval({ approver_email: T, director_email: D })).toBe(
      "pending_director",
    );
  });

  it("팀장과 부장이 같은 사람이면 한 번으로 승인(운영1팀 겸임)", () => {
    expect(statusAfterTeamApproval({ approver_email: D, director_email: D })).toBe("approved");
  });

  it("부장 메일이 없으면 영원히 대기하지 않게 바로 승인", () => {
    expect(statusAfterTeamApproval({ approver_email: T, director_email: null })).toBe("approved");
  });
});
