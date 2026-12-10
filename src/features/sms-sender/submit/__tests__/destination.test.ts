import { describe, it, expect } from "vitest";
import { submittedFolderFor, archiveName } from "../destination";

describe("submittedFolderFor — 현황표 학교의 접수·PIMS 로 제출완료 하위 폴더", () => {
  it("접수만", () =>
    expect(submittedFolderFor({ apply: true, pims: false })).toBe("접수"));
  it("PIMS만", () =>
    expect(submittedFolderFor({ apply: false, pims: true })).toBe("PIMS"));
  it("둘 다", () =>
    expect(submittedFolderFor({ apply: true, pims: true })).toBe("접수+PIMS"));
  it("학교 없음·둘 다 꺼짐 → null", () => {
    expect(submittedFolderFor(null)).toBeNull();
    expect(submittedFolderFor({ apply: false, pims: false })).toBeNull();
  });
});

describe("archiveName — 99 로 옮길 때 KST 날짜 접두", () => {
  it("KST 기준 날짜를 붙인다(UTC 전날 15시 = KST 다음 날)", () => {
    expect(archiveName("a.pdf", new Date("2026-12-09T15:30:00Z"))).toBe(
      "20261210_a.pdf",
    );
  });
});
