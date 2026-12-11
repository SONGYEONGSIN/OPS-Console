import { describe, it, expect } from "vitest";
import {
  SUBMIT_STATUS_LABEL,
  canRequestVerify,
  verifyProgress,
  folderLabel,
  submitStatusBadge,
} from "../_components/submit-status";

describe("submit-status", () => {
  it("상태 글자 — 대기와 판독을 갈라 적는다(어디서 멈췄는지 보이게)", () => {
    expect(SUBMIT_STATUS_LABEL).toEqual({
      unverified: "미검증",
      queued: "대기 중",
      verifying: "판독 중",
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

  describe("verifyProgress — 지금 어디까지 왔는지 한 줄", () => {
    const now = Date.parse("2026-12-11T00:00:00Z"); // KST 09:00
    const base = {
      status: "queued" as const,
      requestedAt: "2026-12-10T23:59:00Z",
      claimedAt: null,
      stalled: false,
    };

    it("대기 — 회사 PC 를 기다리며 몇 분째인지", () => {
      expect(verifyProgress(base, now)).toBe(
        "회사 PC가 가져가길 기다리는 중 (요청 08:59, 1분째)",
      );
    });

    it("대기가 길어지면 무엇을 확인할지 적는다", () => {
      expect(
        verifyProgress(
          { ...base, requestedAt: "2026-12-10T23:22:00Z", stalled: true },
          now,
        ),
      ).toBe(
        "회사 PC가 38분째 가져가지 않습니다 — 판독 프로그램 등록과 PC 전원을 확인하세요",
      );
    });

    it("판독 — 회사 PC 가 가져간 시각", () => {
      expect(
        verifyProgress(
          {
            ...base,
            status: "verifying",
            claimedAt: "2026-12-10T23:57:00Z",
          },
          now,
        ),
      ).toBe("회사 PC가 판독하는 중 (08:57 시작, 3분째)");
    });

    it("판독이 길어지면 회사 PC 를 보라고 적는다", () => {
      expect(
        verifyProgress(
          {
            ...base,
            status: "verifying",
            claimedAt: "2026-12-10T23:45:00Z",
            stalled: true,
          },
          now,
        ),
      ).toBe("판독이 15분째 끝나지 않습니다 — 회사 PC를 확인하세요");
    });

    it("진행 중이 아니면 null", () => {
      for (const status of [
        "unverified",
        "passed",
        "failed",
        "sent",
      ] as const) {
        expect(verifyProgress({ ...base, status }, now)).toBeNull();
      }
    });
  });
});
