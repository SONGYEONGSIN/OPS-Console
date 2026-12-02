import { describe, it, expect } from "vitest";
import { plainTextToMailHtml } from "../plain-text-html";

describe("plainTextToMailHtml", () => {
  it("줄바꿈을 <br> 로 잇는다", () => {
    expect(plainTextToMailHtml("가\n나\n다")).toBe("가<br>나<br>다");
  });

  it("CRLF·CR 을 LF 로 정규화한다", () => {
    expect(plainTextToMailHtml("가\r\n나\r다")).toBe("가<br>나<br>다");
  });

  it("선두 공백은 &nbsp; 로 바꾼다", () => {
    expect(plainTextToMailHtml("1. 첫째\n   * 둘째")).toBe(
      "1. 첫째<br>&nbsp;&nbsp;&nbsp;* 둘째",
    );
  });

  it("선두 공백이 1칸이어도 &nbsp; 로 바꾼다", () => {
    expect(plainTextToMailHtml(" 한 칸")).toBe("&nbsp;한 칸");
  });

  it("줄 중간의 2칸 이상 공백 런은 &nbsp; 로, 단일 공백은 그대로 둔다", () => {
    expect(plainTextToMailHtml("요청 :  값 a b")).toBe(
      "요청 :&nbsp;&nbsp;값 a b",
    );
  });

  it("<script>·&·따옴표를 escape 한다", () => {
    expect(plainTextToMailHtml("<script>alert(1)</script>")).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(plainTextToMailHtml("a & b \"c\" 'd'")).toBe(
      "a &amp; b &quot;c&quot; &#39;d&#39;",
    );
  });

  it("&nbsp; 가 이중 escape 되지 않는다", () => {
    const html = plainTextToMailHtml("  들여쓰기 & 기호");
    expect(html).toBe("&nbsp;&nbsp;들여쓰기 &amp; 기호");
    expect(html).not.toContain("&amp;nbsp;");
  });

  it("빈 줄은 연속 <br> 로 남는다", () => {
    expect(plainTextToMailHtml("가\n\n나")).toBe("가<br><br>나");
  });

  it("빈 문자열은 빈 문자열", () => {
    expect(plainTextToMailHtml("")).toBe("");
  });
});
