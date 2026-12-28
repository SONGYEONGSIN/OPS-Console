import { describe, it, expect } from "vitest";
import { runMatch } from "../algorithm";
import { isNameMatchStrong } from "../similarity";
import type { MisuRow, DepositRow } from "../types";

/**
 * 주식회사 사람인 청구 ↔ （주）사람인 입금.
 *
 * 2026-12-24 1,650,000원 입금의 거래내용 「（주）사람인」이 정규화해도 미수 거래처
 * 「주식회사 사람인」(→ 주식회사사람인)과 같아지지 않아, 금액이 같은데도 불일치로 빠졌다.
 * 거래내용의 괄호가 전각 （ ）(U+FF08·U+FF09)이라 특수 매핑 키도 전각으로 적어야 걸린다.
 * 아래 문자열의 괄호도 실제 입금과 같은 전각이다 — 보통 괄호 "(주)" 로 바꾸면
 * 실제 입금을 검증하지 못한다.
 */

const misu = (customer: string, amount: number): MisuRow =>
  ({
    rowNumber: 94,
    date: "2026-12-14",
    customer,
    amount,
    note: "",
  }) as MisuRow;

const dep = (content: string, amount: number): DepositRow =>
  ({
    row: 3069,
    date: "2026-12-24 09:59:01",
    content,
    amount,
    matchedFlag: "0",
  }) as DepositRow;

describe("isNameMatchStrong — （주）사람인 입금", () => {
  it("전각 괄호 （주）사람인 입금은 주식회사 사람인 미수와 강매칭된다", () => {
    expect(isNameMatchStrong("주식회사 사람인", "（주）사람인")).toBe(true);
  });

  it("다른 거래처 미수와는 강매칭되지 않는다", () => {
    expect(isNameMatchStrong("숙명여자대학교", "（주）사람인")).toBe(false);
  });

  it("다른 주식회사 미수와는 강매칭되지 않는다", () => {
    expect(isNameMatchStrong("주식회사 진학사", "（주）사람인")).toBe(false);
  });
});

describe("runMatch — （주）사람인 입금", () => {
  it("주식회사 사람인 1,650,000 청구와 （주）사람인 1,650,000 입금이 짝지어진다", () => {
    const result = runMatch(
      [misu("주식회사 사람인", 1650000)],
      [dep("（주）사람인", 1650000)],
    );
    expect(result.matched).toHaveLength(1);
    expect(result.matched[0].misuRows).toEqual([94]);
    expect(result.matched[0].depRows).toEqual([3069]);
    expect(result.mismatches).toHaveLength(0);
  });
});
