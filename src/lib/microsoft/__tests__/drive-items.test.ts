import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../auth", () => ({ getGraphToken: vi.fn(async () => "tok") }));

import {
  getItemMeta,
  getDownloadUrl,
  downloadItem,
  moveItem,
  copyItem,
  replaceContent,
  findChildByName,
  uploadBytesToPath,
} from "../drive-items";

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

/** 폴더 children 조회는 이미 있는 폴더로 답해 ensureFolder 가 만들지 않게 한다. */
function mockFetch(
  handler: (url: string, init: RequestInit) => Response | undefined,
) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((async (
    url: string | URL | Request,
    init: RequestInit = {},
  ) => {
    calls.push({ url: String(url), init });
    const r = handler(String(url), init);
    if (r) return r;
    if (String(url).includes("/children")) {
      const segs = [
        "완료",
        "제출완료",
        "접수",
        "99. 이전 자료",
        "제출서류 원본",
      ];
      return new Response(
        JSON.stringify({
          value: segs.map((name) => ({ name, id: `F-${name}`, folder: {} })),
        }),
        { status: 200 },
      );
    }
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch);
  return calls;
}

describe("getItemMeta", () => {
  it("드라이브 항목 메타를 읽고 부모 경로를 루트 기준으로 돌려준다", async () => {
    mockFetch((url) =>
      url.includes("/drives/D/items/I1")
        ? new Response(
            JSON.stringify({
              id: "I1",
              name: "a.pdf",
              eTag: '"{E1},3"',
              size: 1234,
              webUrl: "https://sp/a.pdf",
              parentReference: {
                path: "/drive/root:/내부관리자/03. 학교별 제출 서류",
              },
            }),
            { status: 200 },
          )
        : undefined,
    );
    const res = await getItemMeta("D", "I1");
    expect(res).toEqual({
      ok: true,
      item: {
        id: "I1",
        name: "a.pdf",
        eTag: '"{E1},3"',
        size: 1234,
        webUrl: "https://sp/a.pdf",
        parentPath: "내부관리자/03. 학교별 제출 서류",
      },
    });
  });

  it("드라이브 id 가 붙은 경로(/drives/{id}/root:)도 루트 기준으로 돌려준다", async () => {
    mockFetch((url) =>
      url.includes("/drives/D/items/I2")
        ? new Response(
            JSON.stringify({
              id: "I2",
              name: "b.pdf",
              eTag: "E",
              size: 1,
              webUrl: "w",
              parentReference: {
                path: "/drives/b!abc-1_2/root:/%EB%82%B4%EB%B6%80%EA%B4%80%EB%A6%AC%EC%9E%90/03",
              },
            }),
            { status: 200 },
          )
        : undefined,
    );
    const res = await getItemMeta("D", "I2");
    expect(res.ok && res.item.parentPath).toBe("내부관리자/03");
  });

  it("실패 응답이면 ok:false 이고 던지지 않는다", async () => {
    mockFetch(() => new Response("nope", { status: 404 }));
    const res = await getItemMeta("D", "X");
    expect(res.ok).toBe(false);
  });
});

describe("getDownloadUrl / downloadItem", () => {
  it("@microsoft.graph.downloadUrl 과 eTag 를 돌려준다", async () => {
    mockFetch((url) =>
      url.includes("/drives/D/items/I1")
        ? new Response(
            JSON.stringify({
              id: "I1",
              eTag: "E1",
              "@microsoft.graph.downloadUrl": "https://dl/x",
            }),
            { status: 200 },
          )
        : undefined,
    );
    expect(await getDownloadUrl("D", "I1")).toEqual({
      ok: true,
      url: "https://dl/x",
      eTag: "E1",
    });
  });

  it("주소는 content.downloadUrl 로 고른다 — $select 에 @microsoft.graph.downloadUrl 을 쓰면 Graph 가 그 칸을 빼고 준다(운영 실측 2026-12-11)", async () => {
    const calls = mockFetch((url) =>
      url.includes("/drives/D/items/I1")
        ? new Response(
            JSON.stringify({
              id: "I1",
              eTag: "E1",
              "@microsoft.graph.downloadUrl": "https://dl/x",
            }),
            { status: 200 },
          )
        : undefined,
    );
    await getDownloadUrl("D", "I1");
    const url = decodeURIComponent(calls[0].url);
    expect(url).toContain("$select=id,eTag,content.downloadUrl");
    expect(url).not.toContain("$select=id,eTag,@microsoft.graph.downloadUrl");
  });

  it("downloadItem 은 다운로드 주소에서 바이트를 받는다", async () => {
    const calls = mockFetch((url) => {
      if (url.startsWith("https://dl/x"))
        return new Response("PDFDATA", { status: 200 });
      if (url.includes("/drives/D/items/I1"))
        return new Response(
          JSON.stringify({
            id: "I1",
            eTag: "E1",
            "@microsoft.graph.downloadUrl": "https://dl/x",
          }),
          { status: 200 },
        );
      return undefined;
    });
    const res = await downloadItem("D", "I1");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.bytes.toString()).toBe("PDFDATA");
      expect(res.eTag).toBe("E1");
    }
    // 사전 인증된 주소라 Authorization 을 붙이지 않는다.
    const dl = calls.find((c) => c.url.startsWith("https://dl/x"))!;
    expect(headerOf(dl.init, "Authorization")).toBeUndefined();
  });

  it("다운로드 실패면 ok:false", async () => {
    mockFetch((url) => {
      if (url.startsWith("https://dl/x"))
        return new Response("gone", { status: 410 });
      if (url.includes("/drives/D/items/I1"))
        return new Response(
          JSON.stringify({
            id: "I1",
            eTag: "E1",
            "@microsoft.graph.downloadUrl": "https://dl/x",
          }),
          { status: 200 },
        );
      return undefined;
    });
    expect((await downloadItem("D", "I1")).ok).toBe(false);
  });
});

describe("moveItem", () => {
  it("PATCH /drives/{d}/items/{id} 에 보장한 폴더 id 를 parentReference.id 로 보낸다", async () => {
    const calls = mockFetch((url, init) =>
      init.method === "PATCH" ? new Response("{}", { status: 200 }) : undefined,
    );
    const res = await moveItem("D", "I1", "완료/제출완료/접수");
    expect(res).toEqual({ ok: true });
    const patch = calls.find((c) => c.init.method === "PATCH")!;
    expect(patch.url).toMatch(/\/drives\/D\/items\/I1$/);
    expect(JSON.parse(String(patch.init.body))).toEqual({
      parentReference: { id: "F-접수" },
    });
  });

  it("newName 을 주면 name 도 함께 보낸다", async () => {
    const calls = mockFetch((url, init) =>
      init.method === "PATCH" ? new Response("{}", { status: 200 }) : undefined,
    );
    await moveItem("D", "I1", "99. 이전 자료/제출서류 원본", {
      newName: "20261210_a.pdf",
    });
    const patch = calls.find((c) => c.init.method === "PATCH")!;
    expect(JSON.parse(String(patch.init.body))).toEqual({
      parentReference: { id: "F-제출서류 원본" },
      name: "20261210_a.pdf",
    });
  });

  it("conflict: rename 이면 충돌 시 이름을 바꾸라고 보낸다(덮어쓰기·409 대신)", async () => {
    const calls = mockFetch((url, init) =>
      init.method === "PATCH" ? new Response("{}", { status: 200 }) : undefined,
    );
    await moveItem("D", "I1", "99. 이전 자료/제출서류 원본", { conflict: "rename" });
    const patch = calls.find((c) => c.init.method === "PATCH")!;
    expect(JSON.parse(String(patch.init.body))["@microsoft.graph.conflictBehavior"]).toBe("rename");
  });

  it("대상 폴더를 먼저 보장한다 — 없는 폴더는 만든다", async () => {
    const calls = mockFetch((url, init) => {
      if (init.method === "PATCH") return new Response("{}", { status: 200 });
      if (url.includes("/children") && init.method === "POST")
        return new Response(JSON.stringify({ id: "NEW" }), { status: 201 });
      if (url.includes("/children"))
        return new Response(JSON.stringify({ value: [] }), { status: 200 });
      return undefined;
    });
    await moveItem("D", "I1", "새폴더");
    const created = calls.find(
      (c) => c.url.includes("/children") && c.init.method === "POST",
    );
    expect(created).toBeDefined();
    expect(created!.url).toContain("/drives/D/items/root/children");
  });

  it("PATCH 실패면 ok:false", async () => {
    mockFetch((url, init) =>
      init.method === "PATCH"
        ? new Response("conflict", { status: 409 })
        : undefined,
    );
    const res = await moveItem("D", "I1", "완료");
    expect(res.ok).toBe(false);
  });
});

describe("copyItem", () => {
  it("POST /copy 202 면 성공으로 본다", async () => {
    const calls = mockFetch((url) =>
      url.endsWith("/copy") ? new Response(null, { status: 202 }) : undefined,
    );
    const res = await copyItem(
      "D",
      "I1",
      "99. 이전 자료/제출서류 원본",
      "20261210_a.pdf",
    );
    expect(res).toEqual({ ok: true });
    const copy = calls.find((c) => c.url.endsWith("/copy"))!;
    expect(copy.url).toContain("/drives/D/items/I1/copy");
    expect(copy.init.method).toBe("POST");
    const body = JSON.parse(String(copy.init.body));
    expect(body.name).toBe("20261210_a.pdf");
    expect(body.parentReference).toEqual({ driveId: "D", id: "F-제출서류 원본" });
  });

  it("202 가 아니면 ok:false", async () => {
    mockFetch((url) =>
      url.endsWith("/copy") ? new Response("x", { status: 403 }) : undefined,
    );
    expect((await copyItem("D", "I1", "완료", "a.pdf")).ok).toBe(false);
  });
});

describe("replaceContent", () => {
  it("4MB 이하(3MB)는 If-Match 를 단 PUT 한 번", async () => {
    const calls = mockFetch((url, init) =>
      init.method === "PUT"
        ? new Response(JSON.stringify({ id: "I1", eTag: "E2" }), {
            status: 200,
          })
        : undefined,
    );
    const res = await replaceContent("D", "I1", Buffer.alloc(3 * MB), "E1");
    expect(res).toEqual({ ok: true, eTag: "E2" });
    const puts = calls.filter((c) => c.init.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toMatch(/\/drives\/D\/items\/I1\/content$/);
    expect(headerOf(puts[0].init, "If-Match")).toBe("E1");
    expect(calls.some((c) => c.url.includes("createUploadSession"))).toBe(
      false,
    );
  });

  it("412 이면 conflict:true", async () => {
    mockFetch((url, init) =>
      init.method === "PUT"
        ? new Response("precondition", { status: 412 })
        : undefined,
    );
    const res = await replaceContent("D", "I1", Buffer.alloc(10), "E1");
    expect(res).toMatchObject({ ok: false, conflict: true });
  });

  it("5MB 는 If-Match 를 단 업로드 세션 + 조각 PUT 두 번", async () => {
    const total = 5 * MB;
    const calls = mockFetch((url, init) => {
      if (url.includes("createUploadSession"))
        return new Response(JSON.stringify({ uploadUrl: "https://up/s" }), {
          status: 200,
        });
      if (url.startsWith("https://up/s")) {
        const range = String(headerOf(init, "Content-Range"));
        const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range)!;
        const done = Number(m[2]) === Number(m[3]) - 1;
        return done
          ? new Response(JSON.stringify({ id: "I1", eTag: "E3" }), {
              status: 200,
            })
          : new Response("{}", { status: 202 });
      }
      return undefined;
    });
    const res = await replaceContent("D", "I1", Buffer.alloc(total), "E1");
    expect(res).toEqual({ ok: true, eTag: "E3" });
    const session = calls.find((c) => c.url.includes("createUploadSession"))!;
    expect(session.url).toContain("/drives/D/items/I1/createUploadSession");
    expect(headerOf(session.init, "If-Match")).toBe("E1");
    const chunks = calls.filter((c) => c.url.startsWith("https://up/s"));
    expect(chunks).toHaveLength(2);
    // 조각 크기는 320KiB 배수
    const first = /bytes 0-(\d+)\//.exec(
      String(headerOf(chunks[0].init, "Content-Range")),
    )!;
    expect((Number(first[1]) + 1) % (320 * 1024)).toBe(0);
    // 세션 주소 자체가 인증이다
    expect(headerOf(chunks[0].init, "Authorization")).toBeUndefined();
  });

  it("업로드 세션 생성이 412 면 conflict:true", async () => {
    mockFetch((url) =>
      url.includes("createUploadSession")
        ? new Response("x", { status: 412 })
        : undefined,
    );
    const res = await replaceContent("D", "I1", Buffer.alloc(5 * MB), "E1");
    expect(res).toMatchObject({ ok: false, conflict: true });
  });
});

describe("findChildByName", () => {
  it("있으면 id 를 돌려준다", async () => {
    const calls = mockFetch((url) =>
      url.includes("/root:/")
        ? new Response(JSON.stringify({ id: "C1", name: "a.pdf" }), {
            status: 200,
          })
        : undefined,
    );
    expect(await findChildByName("D", "완료/검토완료", "a.pdf")).toEqual({
      ok: true,
      id: "C1",
    });
    expect(calls[0].url).toContain(
      `/drives/D/root:/${encodeURIComponent("완료")}/${encodeURIComponent("검토완료")}/${encodeURIComponent("a.pdf")}`,
    );
  });

  it("404 면 id:null", async () => {
    mockFetch(() => new Response("nf", { status: 404 }));
    expect(await findChildByName("D", "완료", "a.pdf")).toEqual({
      ok: true,
      id: null,
    });
  });

  it("그 밖의 실패는 ok:false", async () => {
    mockFetch(() => new Response("err", { status: 500 }));
    expect((await findChildByName("D", "완료", "a.pdf")).ok).toBe(false);
  });
});

describe("uploadBytesToPath", () => {
  it("경로의 폴더를 보장하고 그 폴더에 업로드 세션으로 바이트를 올린다(덮어쓰지 않음)", async () => {
    const calls = mockFetch((url, init) => {
      if (url.includes("createUploadSession"))
        return new Response(
          JSON.stringify({ uploadUrl: "https://up/session" }),
          { status: 200 },
        );
      if (url === "https://up/session" && init.method === "PUT")
        return new Response(JSON.stringify({ id: "NEW", webUrl: "w" }), {
          status: 201,
        });
      return undefined;
    });
    const res = await uploadBytesToPath(
      "D",
      "99. 이전 자료/제출서류 원본",
      "20261210_a.pdf",
      Buffer.from("orig"),
    );
    expect(res).toEqual({ ok: true });
    const session = calls.find((c) => c.url.includes("createUploadSession"))!;
    expect(session.url).toContain(
      `/drives/D/items/F-제출서류 원본:/${encodeURIComponent("20261210_a.pdf")}:/createUploadSession`,
    );
    const put = calls.find((c) => c.url === "https://up/session")!;
    expect(Buffer.from(put.init.body as Uint8Array).toString()).toBe("orig");
  });

  it("실패하면 ok:false 이고 던지지 않는다", async () => {
    mockFetch((url) =>
      url.includes("createUploadSession")
        ? new Response("no", { status: 403 })
        : undefined,
    );
    const res = await uploadBytesToPath(
      "D",
      "99. 이전 자료/제출서류 원본",
      "a.pdf",
      Buffer.from("x"),
    );
    expect(res.ok).toBe(false);
  });
});
