import { describe, it, expect } from "vitest";
import { buildVerifyPrompt, parsePageReads } from "../verify-prompt";
import { PAGE_KINDS, SUBMIT_DOC_ORDER } from "../submit-rules";

describe("buildVerifyPrompt", () => {
  const prompt = buildVerifyPrompt();

  it("기준 8종 이름과 기타를 모두 담는다", () => {
    for (const doc of SUBMIT_DOC_ORDER) expect(prompt).toContain(doc);
    expect(prompt).toContain("기타");
    for (const kind of PAGE_KINDS) expect(prompt).toContain(kind);
  });

  it("쪽마다 JSON 한 줄 형식을 요구한다", () => {
    expect(prompt).toContain('"page"');
    expect(prompt).toContain('"issueDate"');
    expect(prompt).toContain('"bothSeals"');
    expect(prompt).toContain("YYYY-MM-DD");
  });
});

describe("parsePageReads", () => {
  it("코드펜스·앞뒤 잡문을 허용한다 (한 줄에 하나)", () => {
    const raw = [
      "판독 결과입니다.",
      "```json",
      '{"page":1,"kind":"위임장","issueDate":null,"bothSeals":false}',
      '{"page":2,"kind":"이용증명원","issueDate":"2026-12-01","bothSeals":false}',
      "```",
      "이상입니다.",
    ].join("\n");
    expect(parsePageReads(raw)).toEqual([
      { page: 1, kind: "위임장", issueDate: null, bothSeals: false },
      {
        page: 2,
        kind: "이용증명원",
        issueDate: "2026-12-01",
        bothSeals: false,
      },
    ]);
  });

  it("JSON 배열 하나로 와도 읽는다", () => {
    const raw =
      '```\n[{"page":1,"kind":"신청서","issueDate":null},{"page":2,"kind":"기타","issueDate":null}]\n```';
    expect(parsePageReads(raw)).toEqual([
      { page: 1, kind: "신청서", issueDate: null },
      { page: 2, kind: "기타", issueDate: null },
    ]);
  });

  it("깨진 JSON 이 끼어 있으면 null", () => {
    const raw =
      '{"page":1,"kind":"위임장","issueDate":null}\n{"page":2,"kind":"신청서","issueDate":';
    expect(parsePageReads(raw)).toBeNull();
  });

  it("스키마에 안 맞는 쪽이 하나라도 있으면 null", () => {
    const raw =
      '{"page":1,"kind":"위임장","issueDate":null}\n{"page":2,"kind":"없는서류","issueDate":null}';
    expect(parsePageReads(raw)).toBeNull();
  });

  it("JSON 이 아예 없으면 null", () => {
    expect(parsePageReads("판독하지 못했습니다")).toBeNull();
    expect(parsePageReads("")).toBeNull();
  });
});
