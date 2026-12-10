import { describe, it, expect } from "vitest";
import {
  FIXED_TO,
  FIXED_CC,
  defaultSubject,
  defaultBody,
  mergeRecipients,
  bodyToHtml,
} from "../mail";

describe("고정 받는 사람·참조", () => {
  it("받는 사람 윤세민·이승범, 참조 송영신만 — 이이화 자동 참조 금지", () => {
    expect(FIXED_TO.map((r) => r.email)).toEqual([
      "tpals101228@sejongnetworks.com",
      "bumm73@sejongtelecom.net",
    ]);
    expect(FIXED_CC).toEqual([
      { email: "ys1114@jinhakapply.com", name: "송영신" },
    ]);
  });
});

describe("기본 제목·본문", () => {
  it("제목", () => {
    expect(defaultSubject("가천대학교")).toBe(
      "[진학어플라이] 가천대학교 SMS 발신번호 사전등록 서류 제출",
    );
  });
  it("본문에 학교와 보내는 사람 이름이 들어간다", () => {
    const b = defaultBody("가천대학교", "홍길동");
    expect(b).toContain("가천대학교");
    expect(b).toContain("홍길동");
  });
});

describe("mergeRecipients", () => {
  it("고정 2명 + 추가, 대소문자·중복 정리", () => {
    const r = mergeRecipients([
      " A@x.com ",
      "a@x.com",
      "BUMM73@sejongtelecom.net",
    ]);
    expect(r).toEqual({
      ok: true,
      to: [...FIXED_TO, { email: "a@x.com" }],
    });
  });
  it("빈 칸은 무시", () => {
    expect(mergeRecipients(["", "  "])).toEqual({
      ok: true,
      to: [...FIXED_TO],
    });
  });
  it("잘못된 주소는 오류", () => {
    const r = mergeRecipients(["not-mail"]);
    expect(r.ok).toBe(false);
  });
});

describe("bodyToHtml", () => {
  it("HTML 을 이스케이프하고 줄바꿈을 <br> 로", () => {
    expect(bodyToHtml("a<b>\nc & d")).toBe("a&lt;b&gt;<br>c &amp; d");
  });
});
