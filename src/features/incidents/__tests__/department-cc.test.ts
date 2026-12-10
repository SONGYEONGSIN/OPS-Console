import { describe, it, expect } from "vitest";
import { departmentCc } from "../department-cc";

describe("departmentCc — 부서별 고정 참조", () => {
  it("운영2팀은 허승철 부장", () => {
    expect(departmentCc("운영부-운영2팀")).toEqual({
      email: "alcure23@jinhakapply.com",
      name: "허승철",
    });
  });

  it("운영1팀은 없다(허승철 부장이 받는 사람)", () => {
    expect(departmentCc("운영부-운영1팀")).toBeNull();
  });
});
