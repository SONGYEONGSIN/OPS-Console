import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../auth", () => ({ getGraphToken: vi.fn(async () => "tok") }));

import { sendGraphMailWithLargeAttachment } from "../sendmail-large";

type Call = { url: string; init: RequestInit };

beforeEach(() => vi.restoreAllMocks());

const MB = 1024 * 1024;

function headerOf(init: RequestInit, name: string): string | undefined {
  const h = (init.headers ?? {}) as Record<string, string>;
  const key = Object.keys(h).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return key ? h[key] : undefined;
}

function mockGraph(
  overrides?: (url: string, init: RequestInit) => Response | undefined,
) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((async (
    url: string | URL | Request,
    init: RequestInit = {},
  ) => {
    const u = String(url);
    calls.push({ url: u, init });
    const o = overrides?.(u, init);
    if (o) return o;
    if (u.endsWith("/messages") && init.method === "POST")
      return new Response(JSON.stringify({ id: "MSG1" }), { status: 201 });
    if (u.includes("/attachments/createUploadSession"))
      return new Response(JSON.stringify({ uploadUrl: "https://up/att" }), {
        status: 201,
      });
    if (u.startsWith("https://up/att")) {
      const range = String(headerOf(init, "Content-Range"));
      const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range)!;
      const done = Number(m[2]) === Number(m[3]) - 1;
      return new Response(
        done ? null : JSON.stringify({ nextExpectedRanges: [] }),
        {
          status: done ? 201 : 200,
        },
      );
    }
    if (u.endsWith("/send")) return new Response(null, { status: 202 });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch);
  return calls;
}

const base = {
  senderUserId: "me@jinhakapply.com",
  to: [{ email: "a@sejong.com", name: "윤세민" }, { email: "b@sejong.net" }],
  cc: [{ email: "c@jinhakapply.com", name: "송영신" }],
  subject: "[제출] 서류",
  html: "<p>본문</p>",
};

describe("sendGraphMailWithLargeAttachment", () => {
  it("1MB 는 초안에 contentBytes 를 넣고 send 한다", async () => {
    const calls = mockGraph();
    const bytes = Buffer.alloc(1 * MB, 7);
    const res = await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: { name: "a.pdf", contentType: "application/pdf", bytes },
    });
    expect(res).toEqual({ ok: true, messageId: "MSG1" });
    const draft = calls.find((c) => c.url.endsWith("/messages"))!;
    expect(draft.url).toContain(
      `/users/${encodeURIComponent("me@jinhakapply.com")}/messages`,
    );
    const body = JSON.parse(String(draft.init.body));
    expect(body.attachments[0].contentBytes).toBe(bytes.toString("base64"));
    expect(body.attachments[0].name).toBe("a.pdf");
    expect(calls.some((c) => c.url.includes("createUploadSession"))).toBe(
      false,
    );
    const send = calls.find((c) => c.url.endsWith("/send"))!;
    expect(send.url).toContain("/messages/MSG1/send");
    expect(send.init.method).toBe("POST");
  });

  it("5MB 는 초안에 첨부 없이 업로드 세션으로 올리고 send 한다", async () => {
    const calls = mockGraph();
    const bytes = Buffer.alloc(5 * MB);
    const res = await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: { name: "big.pdf", contentType: "application/pdf", bytes },
    });
    expect(res).toEqual({ ok: true, messageId: "MSG1" });
    const draft = calls.find((c) => c.url.endsWith("/messages"))!;
    expect(JSON.parse(String(draft.init.body)).attachments).toBeUndefined();
    const session = calls.find((c) =>
      c.url.includes("/attachments/createUploadSession"),
    )!;
    expect(session.url).toContain(
      "/messages/MSG1/attachments/createUploadSession",
    );
    expect(JSON.parse(String(session.init.body))).toEqual({
      attachmentItem: { attachmentType: "file", name: "big.pdf", size: 5 * MB },
    });
    const chunks = calls.filter((c) => c.url.startsWith("https://up/att"));
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(headerOf(chunks[0].init, "Authorization")).toBeUndefined();
    // send 는 조각을 다 올린 뒤
    const sendIdx = calls.findIndex((c) => c.url.endsWith("/send"));
    const lastChunkIdx = calls
      .map((c) => c.url.startsWith("https://up/att"))
      .lastIndexOf(true);
    expect(sendIdx).toBeGreaterThan(lastChunkIdx);
  });

  it("받는 사람 2명·참조 1명이 그대로 실린다", async () => {
    const calls = mockGraph();
    await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: {
        name: "a.pdf",
        contentType: "application/pdf",
        bytes: Buffer.from("x"),
      },
    });
    const body = JSON.parse(
      String(calls.find((c) => c.url.endsWith("/messages"))!.init.body),
    );
    expect(body.toRecipients).toEqual([
      { emailAddress: { address: "a@sejong.com", name: "윤세민" } },
      { emailAddress: { address: "b@sejong.net" } },
    ]);
    expect(body.ccRecipients).toEqual([
      { emailAddress: { address: "c@jinhakapply.com", name: "송영신" } },
    ]);
    expect(body.subject).toBe("[제출] 서류");
    expect(body.body).toEqual({ contentType: "HTML", content: "<p>본문</p>" });
  });

  it("초안 생성 실패면 ok:false 이고 던지지 않는다", async () => {
    mockGraph((u, init) =>
      u.endsWith("/messages") && init.method === "POST"
        ? new Response("forbidden", { status: 403 })
        : undefined,
    );
    const res = await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: {
        name: "a.pdf",
        contentType: "application/pdf",
        bytes: Buffer.from("x"),
      },
    });
    expect(res.ok).toBe(false);
  });

  it("send 실패면 ok:false", async () => {
    mockGraph((u) =>
      u.endsWith("/send") ? new Response("err", { status: 500 }) : undefined,
    );
    const res = await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: {
        name: "a.pdf",
        contentType: "application/pdf",
        bytes: Buffer.from("x"),
      },
    });
    expect(res.ok).toBe(false);
  });

  it("조각 업로드 실패면 send 하지 않고 ok:false", async () => {
    const calls = mockGraph((u) =>
      u.startsWith("https://up/att")
        ? new Response("bad", { status: 400 })
        : undefined,
    );
    const res = await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: {
        name: "big.pdf",
        contentType: "application/pdf",
        bytes: Buffer.alloc(5 * MB),
      },
    });
    expect(res.ok).toBe(false);
    expect(calls.some((c) => c.url.endsWith("/send"))).toBe(false);
  });

  it("네트워크 예외도 ok:false 로 돌려준다", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNRESET"));
    const res = await sendGraphMailWithLargeAttachment({
      ...base,
      attachment: {
        name: "a.pdf",
        contentType: "application/pdf",
        bytes: Buffer.from("x"),
      },
    });
    expect(res.ok).toBe(false);
  });
});
