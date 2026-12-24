import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { kstFormat } from "@/lib/kst-format";
import { CSS } from "../kit";
import {
  renderReportMail,
  type ReportMailInput,
  type ReportSection,
} from "../layout";

/**
 * jinhak-inspect 요약 메일(js_summary.py)의 틀 — FRAME · hero · section · rule · footer — 을 옮긴 것.
 * 바꾼 것은 셋뿐이다: 머리 이름 「운영부 상황실」, 그림 없음, 글 치환(base_words) 없음.
 * 메일 앱은 <style> 을 믿을 수 없어 모양이 인라인 스타일에 있다 — 모양까지 단언한다.
 * 시각은 2026-12-24(목) 11:00 KST 로 고정한다.
 */

const FONT =
  "Pretendard,'Malgun Gothic','맑은 고딕',Apple SD Gothic Neo,sans-serif";
const NOW = new Date("2026-12-24T11:00:00+09:00");
const BAR = '<tr><td height="2" bgcolor="#006547"';
const BAR_END = 'background:#006547">&nbsp;</td></tr>';
const RULE_CELL = '<td height="1" bgcolor="#dddcd6"';
const SPACE =
  '<tr><td style="height:30px;line-height:30px;font-size:0">&nbsp;</td></tr>';
const FOOTER_TD = '<tr><td align="center" style="padding:20px 0 8px">';
const KV_TABLE =
  '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed">';
const GAP_10 =
  '<div style="height:10px;line-height:10px;font-size:0">&nbsp;</div>';

const FAILED: ReportSection = {
  title: "실패 1건",
  rows: [{ label: "입금 매칭", values: ["10:00", "엑셀 다운로드 타임아웃"] }],
};
const MISSED: ReportSection = {
  title: "미실행 1건",
  rows: [{ label: "마감 스크랩", values: ["마지막 —"] }],
};
const HEALTHY: ReportSection = {
  title: "정상 2개",
  lines: ["입금 매칭(2) · 마감 스크랩"],
};

function render(over: Partial<ReportMailInput> = {}) {
  return renderReportMail(
    {
      subject: "자동화 일일 보고 — 12. 24.",
      preheader: "정상 5 · 실패 1 · 미실행 1",
      kind: "자동화 일일 보고",
      title: "실패 1건 · 미실행 1건",
      sections: [FAILED],
      ...over,
    },
    new Date(),
  );
}

const count = (html: string, part: string) => html.split(part).length - 1;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("renderReportMail — 제목", () => {
  it("제목 앞에 [운영부 상황실] 을 붙인다", () => {
    expect(render().subject).toBe("[운영부 상황실] 자동화 일일 보고 — 12. 24.");
  });
});

describe("renderReportMail — 틀 (js_summary.FRAME)", () => {
  it("DOCTYPE 에 lang=ko, 밝은 색으로 고정한다", () => {
    const { html } = render();
    expect(html.startsWith('<!DOCTYPE html><html lang="ko"')).toBe(true);
    expect(html).toContain(
      '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    );
    expect(html).toContain(
      '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">',
    );
  });

  it("단추의 VML 이 그려지도록 html 에 VML 이름공간을 둔다 (js_mail 틀)", () => {
    expect(render().html).toContain(
      '<html lang="ko" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">',
    );
  });

  it("웹폰트는 클래식 Outlook 밖에서만 건다", () => {
    expect(render().html).toContain(
      '<!--[if !mso]><!--><link href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css" rel="stylesheet"><!--<![endif]-->',
    );
  });

  it("휴대폰 규칙을 style 에 담는다", () => {
    expect(render().html).toContain(`<style>${CSS}</style></head>`);
  });

  it("본문 폭 600 — 클래식 Outlook 은 600 표, 나머지 앱은 max-width", () => {
    const { html } = render();
    expect(html).toContain(
      '<tr><td align="center" style="padding:32px 20px"><!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->',
    );
    expect(html).toContain(
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">',
    );
    expect(
      html.endsWith(
        "<!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>",
      ),
    ).toBe(true);
  });

  it("미리보기 글이 body 첫 자식이다", () => {
    expect(render({ preheader: "정상 5 · 실패 1" }).html).toContain(
      '<body style="margin:0;padding:0"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#dedad2;opacity:0">정상 5 · 실패 1',
    );
  });

  it("바탕색을 칠하지 않는다 — 칠한 칸은 띠·선·단추뿐", () => {
    const { html } = render({
      sections: [FAILED, MISSED],
      action: { href: "https://ops.example.com", label: "열기" },
    });
    expect(html).toContain('<body style="margin:0;padding:0">');
    const bgcolors = [...html.matchAll(/bgcolor="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(bgcolors)).toEqual(new Set(["#006547", "#dddcd6"]));
    const backgrounds = [...html.matchAll(/background:([^;"]+)/g)].map(
      (m) => m[1],
    );
    expect(new Set(backgrounds)).toEqual(
      new Set(["#006547", "#dddcd6", "#e4f0e9"]),
    );
    expect(html).not.toContain("background-color");
  });
});

describe("renderReportMail — 머리 (js_summary.hero)", () => {
  it("작은 줄은 13px 회색 「운영부 상황실 · 종류 · 날짜(한국 시각)」", () => {
    const day = kstFormat({
      month: "long",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(NOW);
    expect(render().html).toContain(
      `<tr><td style="padding:0 0 24px"><p style="margin:0;font-family:${FONT};font-size:13px;line-height:20px;color:#5b5a56;word-break:keep-all;">운영부 상황실 · 자동화 일일 보고 · ${day}</p>`,
    );
  });

  it("작은 줄 아래 14px 띄우고 26px/36px 굵은 제목", () => {
    expect(render({ title: "이상 없음" }).html).toContain(
      `<div style="height:14px;line-height:14px;font-size:0">&nbsp;</div><h1 class="h1" style="margin:0;font-family:${FONT};font-size:26px;line-height:36px;color:#1c1b1a;font-weight:bold;letter-spacing:-0.02em;word-break:keep-all">이상 없음</h1>`,
    );
  });

  it("줄·안내·단추가 없으면 머리는 제목에서 끝나고 바로 띠를 긋는다", () => {
    const { html } = render();
    expect(html).toContain(`</h1></td></tr>${BAR}`);
    expect(html).not.toContain("v:roundrect");
    expect(html).not.toContain('class="btn"');
  });

  it("label 없는 줄은 15px 먹색, 위 6px", () => {
    expect(
      render({ lines: [{ text: "제안 3건 · 변경 대학 2곳" }] }).html,
    ).toContain(
      `</h1><p style="margin:6px 0 0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">제안 3건 · 변경 대학 2곳</p>`,
    );
  });

  it("label 있는 줄은 회색 label 뒤에 값, 위 10px", () => {
    expect(
      render({
        lines: [{ label: "자동화", text: "정상 5 · 실패 1 · 미실행 1" }],
      }).html,
    ).toContain(
      `<p style="margin:10px 0 0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;"><span style="color:#5b5a56">자동화</span>&nbsp; 정상 5 · 실패 1 · 미실행 1</p>`,
    );
  });

  it("안내는 13px #9a3412 — 줄마다 위 12px", () => {
    const note = (text: string) =>
      `<p style="margin:12px 0 0;font-family:${FONT};font-size:13px;line-height:20px;color:#9a3412;word-break:keep-all;">${text}</p>`;
    expect(
      render({
        notes: [
          "자동화가 실패하면 바로 알려드려요.",
          "같은 실패가 이어지면 처음 한 번만 보냅니다.",
        ],
      }).html,
    ).toContain(
      note("자동화가 실패하면 바로 알려드려요.") +
        note("같은 실패가 이어지면 처음 한 번만 보냅니다."),
    );
  });

  it("action 이 있으면 안내 아래 10px 띄우고 단추를 단다", () => {
    const { html } = render({
      notes: ["확인 후 자동화 페이지에서 발행하세요."],
      action: {
        href: "https://ops.example.com/r/briefing/t1",
        label: "미리보기 열기",
      },
    });
    expect(html).toContain(
      '발행하세요.</p><div style="margin:10px 0 0"><!--[if mso]><v:roundrect',
    );
    expect(html).toContain(
      '<a class="btn" href="https://ops.example.com/r/briefing/t1"',
    );
    expect(html).toContain("미리보기 열기</a><!--<![endif]--></div></td></tr>");
  });

  it("머리 글을 escape 한다", () => {
    const { html } = render({
      preheader: "<pre>",
      kind: "<k>",
      title: `"T" & 'U'`,
      lines: [{ label: "<l>", text: "<t>" }],
      notes: ["<n>"],
    });
    expect(html).toContain("운영부 상황실 · &lt;k&gt; · ");
    expect(html).toContain("&quot;T&quot; &amp; &#x27;U&#x27;</h1>");
    expect(html).toContain(
      '<span style="color:#5b5a56">&lt;l&gt;</span>&nbsp; &lt;t&gt;</p>',
    );
    expect(html).toContain(">&lt;n&gt;</p>");
    expect(html).toContain('opacity:0">&lt;pre&gt;');
    for (const raw of ["<k>", "<l>", "<t>", "<n>", "<pre>"]) {
      expect(html).not.toContain(raw);
    }
  });
});

describe("renderReportMail — 섹션 (js_summary.section)", () => {
  it("16px 초록 머리 → 13px 회색 why(위 2px) → 10px → 표", () => {
    const { html } = render({
      sections: [{ ...FAILED, why: "방금 실패한 잡입니다." }],
    });
    expect(html).toContain(
      `<tr><td style="padding:28px 0 0"><p style="margin:0;font-family:${FONT};font-size:16px;line-height:25px;color:#006547;word-break:keep-all;"><b>실패 1건</b></p>` +
        `<p style="margin:2px 0 0;font-family:${FONT};font-size:13px;line-height:20px;color:#5b5a56;word-break:keep-all;">방금 실패한 잡입니다.</p>` +
        GAP_10 +
        KV_TABLE,
    );
    expect(html).toContain(">입금 매칭</span>");
    expect(html).toContain(">엑셀 다운로드 타임아웃</p>");
  });

  it("첫 섹션은 위 28px, 다음부터 26px — 섹션 사이에 1px 선", () => {
    const { html } = render({ sections: [FAILED, MISSED, HEALTHY] });
    expect(count(html, '<tr><td style="padding:28px 0 0">')).toBe(1);
    expect(count(html, RULE_CELL)).toBe(2);
    // 선 둘 + 둘째·셋째 섹션
    expect(count(html, '<tr><td style="padding:26px 0 0">')).toBe(4);
    expect(html).toMatch(
      /<b>실패 1건<\/b>[\s\S]*<td height="1" bgcolor="#dddcd6"[\s\S]*<b>미실행 1건<\/b>[\s\S]*<td height="1" bgcolor="#dddcd6"[\s\S]*<b>정상 2개<\/b>/,
    );
  });

  it("줄은 15px 먹색 — 둘째 줄부터 위 6px, 표가 이어지면 10px 띄운다", () => {
    const { html } = render({
      sections: [
        {
          title: "회사 PC 폴러",
          lines: ["3개 정상 · 1개 멈춤", "판정 불가 1개"],
          rows: [{ label: "우편물 판독", values: ["멈춤"] }],
        },
      ],
    });
    expect(html).toContain(
      `<b>회사 PC 폴러</b></p>${GAP_10}` +
        `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">3개 정상 · 1개 멈춤</p>` +
        `<p style="margin:6px 0 0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">판정 불가 1개</p>` +
        GAP_10 +
        KV_TABLE,
    );
  });

  it("줄만 있는 섹션은 표 없이 줄에서 끝난다", () => {
    const { html } = render({ sections: [HEALTHY] });
    expect(html).toContain("입금 매칭(2) · 마감 스크랩</p></td></tr>");
    expect(html).not.toContain(KV_TABLE);
  });

  it("줄도 표도 없는 섹션은 그리지 않는다", () => {
    const { html } = render({
      sections: [
        FAILED,
        { title: "빈 표", rows: [] },
        { title: "빈 줄", lines: [] },
        { title: "아무것도 없음", why: "설명만 있다" },
        HEALTHY,
      ],
    });
    expect(count(html, RULE_CELL)).toBe(1);
    expect(html).toContain("<b>정상 2개</b>");
    for (const gone of ["빈 표", "빈 줄", "아무것도 없음", "설명만 있다"]) {
      expect(html).not.toContain(gone);
    }
  });

  it("섹션 글을 escape 한다", () => {
    const { html } = render({
      sections: [{ title: "<s>", why: "<w>", lines: ["<l> & 'q'"] }],
    });
    expect(html).toContain("<b>&lt;s&gt;</b>");
    expect(html).toContain(">&lt;w&gt;</p>");
    expect(html).toContain(">&lt;l&gt; &amp; &#x27;q&#x27;</p>");
    for (const raw of ["<s>", "<w>", "<l>"]) {
      expect(html).not.toContain(raw);
    }
  });
});

describe("renderReportMail — 끝 (js_summary.footer)", () => {
  it("섹션이 있으면 30px 띄우고 띠를 하나 더 긋고 꼬리말", () => {
    const { html } = render({ sections: [FAILED] });
    expect(count(html, BAR)).toBe(2);
    expect(html).toContain(SPACE + BAR);
    expect(html).toContain(BAR_END + FOOTER_TD);
  });

  it("섹션이 하나도 없으면 머리 아래 띠 하나로 끝난다", () => {
    for (const sections of [[], [{ title: "빈 표", rows: [] }]]) {
      const { html } = render({ sections });
      expect(count(html, BAR)).toBe(1);
      expect(html).toContain(`</h1></td></tr>${BAR}`);
      expect(html).toContain(BAR_END + FOOTER_TD);
      expect(html).not.toContain(SPACE);
    }
  });

  it("꼬리말은 가운데 13px 회색 「운영부 상황실 · MM-dd HH:mm 보냄」", () => {
    expect(render().html).toContain(
      `${FOOTER_TD}<p style="margin:0;font-family:${FONT};font-size:13px;line-height:20px;color:#5b5a56;word-break:keep-all;"><b style="color:#1c1b1a">운영부 상황실</b> · 12-24 11:00 보냄</p></td></tr>`,
    );
  });

  it("꼬리말 시각도 한국 시각이다 — 자정 직후는 그날 00시", () => {
    vi.setSystemTime(new Date("2026-12-23T15:05:00Z")); // KST 12-24 00:05
    expect(render().html).toContain("운영부 상황실</b> · 12-24 00:05 보냄");
  });
});

describe("renderReportMail — jinhak 에서 바꾼 것", () => {
  it("머리 이름은 운영부 상황실 — 요강이도 그림(img·cid)도 없다", () => {
    const { html } = render({
      sections: [FAILED, HEALTHY],
      action: { href: "https://ops.example.com", label: "열기" },
    });
    expect(html).toContain('<b style="color:#1c1b1a">운영부 상황실</b>');
    expect(html).not.toContain("요강이");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("cid:");
  });

  it("글을 고치지 않는다 — MOA 가 기초자료로 바뀌지 않는다", () => {
    const { html } = render({
      title: "MOA 로그인 실패",
      sections: [{ title: "MOA 점검", lines: ["MOA 에 인증번호가 안 왔다"] }],
    });
    expect(html).toContain("MOA 로그인 실패</h1>");
    expect(html).toContain("MOA 에 인증번호가 안 왔다</p>");
    expect(html).not.toContain("기초자료");
  });
});
