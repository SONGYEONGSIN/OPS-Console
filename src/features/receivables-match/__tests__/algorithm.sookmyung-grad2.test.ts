import { describe, it, expect } from "vitest";
import { runMatch } from "../algorithm";
import { isNameMatchStrong } from "../similarity";
import type { MisuRow, DepositRow } from "../types";

/**
 * 숙명여자대학교 청구 ↔ 대학원2차수수 입금.
 *
 * 2026-12-22 260,000원 입금의 거래내용에 학교 이름이 없어(정규화 유사도 0.00)
 * 매칭도 불일치 확인 요청도 되지 않았다. 사용자 확인으로 숙명여대 대학원 2차 수수료다.
 */

const misu = (customer: string, amount: number): MisuRow =>
  ({
    rowNumber: 15,
    date: "2026-11-27",
    customer,
    amount,
    note: "",
  }) as MisuRow;

const dep = (content: string, amount: number): DepositRow =>
  ({
    row: 3033,
    date: "2026-12-22 12:28:26",
    content,
    amount,
    matchedFlag: "0",
  }) as DepositRow;

describe("isNameMatchStrong — 대학원2차수수 입금", () => {
  it("대학원2차수수 입금은 숙명여자대학교 미수와 강매칭된다", () => {
    expect(isNameMatchStrong("숙명여자대학교", "대학원2차수수")).toBe(true);
  });

  it("다른 대학 미수와는 강매칭되지 않는다", () => {
    expect(isNameMatchStrong("명지대학교", "대학원2차수수")).toBe(false);
  });
});

describe("runMatch — 대학원2차수수 입금", () => {
  it("숙명여자대학교 260,000 청구와 대학원2차수수 260,000 입금이 짝지어진다", () => {
    const result = runMatch(
      [misu("숙명여자대학교", 260000)],
      [dep("대학원2차수수", 260000)],
    );
    expect(result.matched).toHaveLength(1);
    expect(result.matched[0].misuRows).toEqual([15]);
    expect(result.matched[0].depRows).toEqual([3033]);
    expect(result.mismatches).toHaveLength(0);
  });
});
