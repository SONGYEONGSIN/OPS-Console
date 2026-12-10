import { describe, it, expect } from "vitest";
import {
  SUBMIT_STATUS_LABEL,
  canRequestVerify,
  folderLabel,
  submitStatusBadge,
} from "../_components/submit-status";

describe("submit-status", () => {
  it("상태 글자 — 대기·판독 중은 같은 '검증 중…'", () => {
    expect(SUBMIT_STATUS_LABEL).toEqual({
      unverified: "미검증",
      queued: "검증 중…",
      verifying: "검증 중…",
      passed: "통과",
      failed: "실패",
      sending: "발송 중…",
      sent: "발송완료",
    });
  });

  it("다시 검증은 미검증·실패·통과(파일이 바뀐 경우) — 대기·판독·발송 중·발송완료는 아니다", () => {
    expect(canRequestVerify("unverified")).toBe(true);
    expect(canRequestVerify("failed")).toBe(true);
    expect(canRequestVerify("passed")).toBe(true);
    for (const s of ["queued", "verifying", "sending", "sent"] as const) {
      expect(canRequestVerify(s)).toBe(false);
    }
  });

  it("빈 위치는 최상위", () => {
    expect(folderLabel("")).toBe("최상위");
    expect(folderLabel("완료/검토완료")).toBe("완료/검토완료");
  });

  it("실패는 주의 색, 통과는 완료 색", () => {
    expect(submitStatusBadge("failed")).toContain("bg-vermilion-deep");
    expect(submitStatusBadge("passed")).toContain("bg-ink");
  });
});
