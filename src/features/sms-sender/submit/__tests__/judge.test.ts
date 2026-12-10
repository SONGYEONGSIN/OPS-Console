import { describe, it, expect } from "vitest";
import { judgeSubmission, type PageRead } from "../judge";
import { REQUIRED, CONDITIONAL, SUBMIT_DOC_ORDER } from "../submit-rules";

const TODAY = "2026-12-10";

/** 기준 순서대로 8종, 기한 안 — 위탁계약서는 날인 둘 쪽 */
function normal(): PageRead[] {
  return [
    { page: 1, kind: "위임장", issueDate: null },
    { page: 2, kind: "신청서", issueDate: null },
    { page: 3, kind: "법인인감증명서", issueDate: "2026-11-01" },
    { page: 4, kind: "사업자등록증", issueDate: null },
    { page: 5, kind: "이용증명원", issueDate: "2026-12-01" },
    { page: 6, kind: "신분증", issueDate: null },
    { page: 7, kind: "재직증명서", issueDate: "2026-12-01" },
    { page: 8, kind: "위탁계약서", issueDate: null, bothSeals: true },
  ];
}

const without = (pages: PageRead[], kind: string) =>
  pages.filter((p) => p.kind !== kind).map((p, i) => ({ ...p, page: i + 1 }));

describe("submit-rules", () => {
  it("필수 6종 · 조건부 2종 · 쪽 순서 8종", () => {
    expect(SUBMIT_DOC_ORDER).toEqual([
      "위임장",
      "신청서",
      "법인인감증명서",
      "사업자등록증",
      "이용증명원",
      "신분증",
      "재직증명서",
      "위탁계약서",
    ]);
    expect([...REQUIRED].sort()).toEqual(
      [
        "위임장",
        "신청서",
        "사업자등록증",
        "이용증명원",
        "재직증명서",
        "위탁계약서",
      ].sort(),
    );
    expect(CONDITIONAL).toEqual(["법인인감증명서", "신분증"]);
  });
});

describe("judgeSubmission", () => {
  it("정상 8종 순서대로, 기한 안 → 통과, 재정렬 없음", () => {
    expect(judgeSubmission(normal(), TODAY)).toEqual({
      verdict: "passed",
      failures: [],
      warnings: [],
      reorder: null,
    });
  });

  it("필수 서류(이용증명원)가 없으면 실패", () => {
    const j = judgeSubmission(without(normal(), "이용증명원"), TODAY);
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain("필수 서류 없음: 이용증명원");
  });

  it("조건부 서류(신분증)가 없으면 경고만 하고 통과", () => {
    const j = judgeSubmission(without(normal(), "신분증"), TODAY);
    expect(j.verdict).toBe("passed");
    expect(j.warnings).toContain("신분증 없음(대체·생략 가능 — 확인 필요)");
  });

  it("이용증명원 1개월 지나면 실패", () => {
    const pages = normal().map((p) =>
      p.kind === "이용증명원" ? { ...p, issueDate: "2026-11-09" } : p,
    );
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain(
      "이용증명원 발급기한 초과(2026-11-09 발급, 1개월)",
    );
  });

  it("이용증명원 딱 1개월 되는 날까지 유효", () => {
    const pages = normal().map((p) =>
      p.kind === "이용증명원" ? { ...p, issueDate: "2026-11-10" } : p,
    );
    expect(judgeSubmission(pages, TODAY).verdict).toBe("passed");
  });

  it("월말 발급은 다음 달 말일까지 — 1/31 발급은 2/28 까지 유효, 3/1 실패", () => {
    const pages = normal().map((p) => {
      if (p.kind === "이용증명원") return { ...p, issueDate: "2026-01-31" };
      if (p.kind === "법인인감증명서" || p.kind === "재직증명서")
        return { ...p, issueDate: "2026-02-01" };
      return p;
    });
    expect(judgeSubmission(pages, "2026-02-28").verdict).toBe("passed");
    const j = judgeSubmission(pages, "2026-03-01");
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain(
      "이용증명원 발급기한 초과(2026-01-31 발급, 1개월)",
    );
  });

  it("재직증명서 발급일을 못 읽으면 실패", () => {
    const pages = normal().map((p) =>
      p.kind === "재직증명서" ? { ...p, issueDate: null } : p,
    );
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain("재직증명서 발급일을 읽지 못했습니다");
  });

  it("위탁계약서에 날인 둘 쪽이 없으면 실패", () => {
    const pages = normal().map((p) =>
      p.kind === "위탁계약서" ? { ...p, bothSeals: false } : p,
    );
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain(
      "위탁계약서: 학교·진학 날인이 함께 있는 쪽이 없습니다",
    );
  });

  it("위탁계약서 3쪽 중 날인 쪽 1장만 맨 끝에 남긴다", () => {
    const pages: PageRead[] = [
      ...normal().slice(0, 7),
      { page: 8, kind: "위탁계약서", issueDate: null, bothSeals: false },
      { page: 9, kind: "위탁계약서", issueDate: null, bothSeals: true },
      { page: 10, kind: "위탁계약서", issueDate: null, bothSeals: false },
    ];
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("passed");
    expect(j.reorder).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
    expect(j.warnings).toContain("위탁계약서 3쪽 중 날인 쪽 1장만 남깁니다");
  });

  it("순서가 뒤섞이면 기준 순서로 재정렬", () => {
    const pages: PageRead[] = [
      { page: 1, kind: "신청서", issueDate: null },
      { page: 2, kind: "위임장", issueDate: null },
      { page: 3, kind: "위탁계약서", issueDate: null, bothSeals: true },
      { page: 4, kind: "재직증명서", issueDate: "2026-12-01" },
      { page: 5, kind: "사업자등록증", issueDate: null },
      { page: 6, kind: "이용증명원", issueDate: "2026-12-01" },
      { page: 7, kind: "신분증", issueDate: null },
      { page: 8, kind: "법인인감증명서", issueDate: "2026-11-01" },
    ];
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("passed");
    expect(j.reorder).toEqual([2, 1, 8, 5, 6, 7, 4, 3]);
  });

  it("알 수 없는 쪽은 경고하고 재직증명서 뒤 · 위탁계약서 앞에 둔다", () => {
    const base = normal();
    const pages: PageRead[] = [
      ...base.slice(0, 3),
      { page: 4, kind: "기타", issueDate: null },
      ...base.slice(3).map((p) => ({ ...p, page: p.page + 1 })),
    ];
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("passed");
    expect(j.warnings).toContain("알 수 없는 쪽: 4쪽");
    expect(j.reorder).toEqual([1, 2, 3, 5, 6, 7, 8, 4, 9]);
  });

  it("같은 서류 여러 쪽은 원래 상대 순서를 지키며 붙어 있다", () => {
    const pages: PageRead[] = [
      { page: 1, kind: "신청서", issueDate: null },
      { page: 2, kind: "위임장", issueDate: null },
      { page: 3, kind: "신청서", issueDate: null },
      ...normal()
        .slice(2)
        .map((p, i) => ({ ...p, page: i + 4 })),
    ];
    const j = judgeSubmission(pages, TODAY);
    expect(j.reorder).toEqual([2, 1, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("실패하면 재정렬하지 않는다", () => {
    const j = judgeSubmission(
      without(without(normal(), "이용증명원"), "위임장").reverse(),
      TODAY,
    );
    expect(j.verdict).toBe("failed");
    expect(j.reorder).toBeNull();
  });

  it("판독이 쪽을 빠뜨리면 실패", () => {
    const pages = normal().filter((p) => p.page !== 4);
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain(
      "판독이 모든 쪽을 다루지 않았습니다(1~8쪽이 빠짐없이 한 번씩 있어야 합니다)",
    );
    expect(j.reorder).toBeNull();
  });

  it("같은 쪽이 두 번 나오면 실패", () => {
    const pages = [
      ...normal(),
      {
        page: 8,
        kind: "위탁계약서" as const,
        issueDate: null,
        bothSeals: true,
      },
    ];
    expect(judgeSubmission(pages, TODAY).verdict).toBe("failed");
  });

  it("줄이 쪽 순서와 다르게 와도 실제 쪽 순서로 판단한다", () => {
    const pages = normal().reverse();
    expect(judgeSubmission(pages, TODAY)).toMatchObject({
      verdict: "passed",
      reorder: null,
    });
  });

  it("발급일이 오늘보다 뒤면(잘못 읽음) 실패", () => {
    const pages = normal().map((p) =>
      p.kind === "재직증명서" ? { ...p, issueDate: "2027-01-05" } : p,
    );
    const j = judgeSubmission(pages, TODAY);
    expect(j.verdict).toBe("failed");
    expect(j.failures).toContain(
      "재직증명서 발급일이 오늘보다 뒤입니다(2027-01-05) — 판독을 확인하세요",
    );
  });
});
