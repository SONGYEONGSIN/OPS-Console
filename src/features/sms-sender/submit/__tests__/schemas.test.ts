import { describe, it, expect } from "vitest";
import { verifyResultSchema, SUBMISSION_STATUS } from "../schemas";

const ok = {
  pages: [{ page: 1, kind: "위임장", issueDate: null }],
  judgement: {
    verdict: "failed",
    failures: ["필수 서류 없음: 신청서"],
    warnings: [],
    reorder: null,
  },
  readAt: "2026-12-10T01:00:00.000Z",
};

describe("verifyResultSchema", () => {
  it("정상 판독 결과를 통과시킨다", () => {
    expect(verifyResultSchema.safeParse(ok).success).toBe(true);
  });

  it("모르는 쪽 종류는 거부한다", () => {
    const bad = {
      ...ok,
      pages: [{ page: 1, kind: "주민등록등본", issueDate: null }],
    };
    expect(verifyResultSchema.safeParse(bad).success).toBe(false);
  });

  it("발급일은 YYYY-MM-DD 만", () => {
    const bad = {
      ...ok,
      pages: [{ page: 1, kind: "재직증명서", issueDate: "2026.12.01" }],
    };
    expect(verifyResultSchema.safeParse(bad).success).toBe(false);
  });
});

describe("SUBMISSION_STATUS", () => {
  it("마이그레이션 CHECK 와 같은 일곱 값", () => {
    expect(SUBMISSION_STATUS).toEqual([
      "unverified",
      "queued",
      "verifying",
      "passed",
      "failed",
      "sending",
      "sent",
    ]);
  });
});
