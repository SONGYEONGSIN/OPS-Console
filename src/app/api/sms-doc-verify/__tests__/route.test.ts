import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

type Filter = [string, string, unknown];
type Update = { payload: Record<string, unknown>; filters: Filter[] };

const state = {
  candidates: [] as Record<string, unknown>[],
  orFilter: null as string | null,
  claimed: null as Record<string, unknown> | null,
  updates: [] as Update[],
  download: { ok: true, url: "https://dl.test/a.pdf", eTag: '"e1"' } as
    { ok: true; url: string; eTag: string } | { ok: false; error: string },
  reports: [] as unknown[],
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const filters: Filter[] = [];
      const chain = {
        select: () => chain,
        or: (f: string) => {
          state.orFilter = f;
          return chain;
        },
        order: () => chain,
        limit: () => Promise.resolve({ data: state.candidates, error: null }),
        update: (payload: Record<string, unknown>) => {
          state.updates.push({ payload, filters });
          return chain;
        },
        eq: (col: string, v: unknown) => {
          filters.push(["eq", col, v]);
          return chain;
        },
        maybeSingle: () =>
          Promise.resolve({ data: state.claimed, error: null }),
        then: (r: (v: { error: null }) => unknown) => r({ error: null }),
      };
      return chain;
    },
  }),
}));

vi.mock("@/lib/microsoft/drive-items", () => ({
  getDownloadUrl: () => Promise.resolve(state.download),
}));

vi.mock("@/features/sms-sender/submit/verify-flow", () => ({
  processVerifyReport: (input: unknown) => {
    state.reports.push(input);
    return Promise.resolve({ ok: true });
  },
}));

const { GET, POST } = await import("../route");

const req = (init: { method: string; body?: unknown; auth?: string }) =>
  new Request("http://x/api/sms-doc-verify", {
    method: init.method,
    headers: init.auth ? { authorization: init.auth } : {},
    body: init.body ? JSON.stringify(init.body) : undefined,
  }) as unknown as NextRequest;

const AUTH = "Bearer s3cret";

describe("학교 제출서류 판독 큐 endpoint", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "s3cret";
    process.env.SHAREPOINT_DRIVE_ID = "drive1";
    state.candidates = [];
    state.orFilter = null;
    state.claimed = null;
    state.updates = [];
    state.download = { ok: true, url: "https://dl.test/a.pdf", eTag: '"e1"' };
    state.reports = [];
  });

  it("비밀키가 없거나 틀리면 401", async () => {
    expect((await GET(req({ method: "GET" }))).status).toBe(401);
    expect((await GET(req({ method: "GET", auth: "Bearer x" }))).status).toBe(
      401,
    );
    expect(
      (await POST(req({ method: "POST", body: { id: "a", error: "e" } })))
        .status,
    ).toBe(401);
  });

  it("큐가 비면 job:null", async () => {
    const res = await GET(req({ method: "GET", auth: AUTH }));
    expect(await res.json()).toEqual({ ok: true, job: null });
    expect(state.updates).toHaveLength(0);
  });

  it("queued 와 10분 지난 verifying 을 후보로 찾는다", async () => {
    await GET(req({ method: "GET", auth: AUTH }));
    expect(state.orFilter).toContain("status.eq.queued");
    expect(state.orFilter).toMatch(/status\.eq\.verifying,claimed_at\.lt\./);
  });

  it("queued 1건을 조건부로 claim 해 job 을 준다", async () => {
    state.candidates = [
      { drive_item_id: "item1", status: "queued", claimed_at: null },
    ];
    state.claimed = { drive_item_id: "item1", file_name: "가나대학교.pdf" };
    const body = await (await GET(req({ method: "GET", auth: AUTH }))).json();
    expect(body.ok).toBe(true);
    expect(body.job).toMatchObject({
      id: "item1",
      fileName: "가나대학교.pdf",
      downloadUrl: "https://dl.test/a.pdf",
      eTag: '"e1"',
    });
    expect(body.job.prompt).toContain("위탁계약서");
    const u = state.updates[0];
    expect(u.payload.status).toBe("verifying");
    expect(u.filters).toContainEqual(["eq", "status", "queued"]);
  });

  it("10분 지난 verifying 을 다시 claim — claimed_at 이 그대로일 때만", async () => {
    const stale = "2026-12-10T00:00:00.000Z";
    state.candidates = [
      { drive_item_id: "item1", status: "verifying", claimed_at: stale },
    ];
    state.claimed = { drive_item_id: "item1", file_name: "가나대학교.pdf" };
    const body = await (await GET(req({ method: "GET", auth: AUTH }))).json();
    expect(body.job?.id).toBe("item1");
    const u = state.updates[0];
    expect(u.filters).toContainEqual(["eq", "status", "verifying"]);
    expect(u.filters).toContainEqual(["eq", "claimed_at", stale]);
    expect(u.payload.claimed_at).not.toBe(stale);
  });

  it("다른 폴러가 먼저 가져가면 job:null", async () => {
    state.candidates = [
      { drive_item_id: "item1", status: "queued", claimed_at: null },
    ];
    state.claimed = null;
    expect(
      await (await GET(req({ method: "GET", auth: AUTH }))).json(),
    ).toEqual({
      ok: true,
      job: null,
    });
  });

  it("내려받기 주소를 못 받으면 failed 로 두고 job:null", async () => {
    state.candidates = [
      { drive_item_id: "item1", status: "queued", claimed_at: null },
    ];
    state.claimed = { drive_item_id: "item1", file_name: "가나대학교.pdf" };
    state.download = { ok: false, error: "404" };
    expect(
      await (await GET(req({ method: "GET", auth: AUTH }))).json(),
    ).toEqual({
      ok: true,
      job: null,
    });
    expect(state.updates[1].payload).toMatchObject({ status: "failed" });
    expect(String(state.updates[1].payload.error)).toContain("404");
  });

  it("POST 판독 보고를 processVerifyReport 로 넘긴다", async () => {
    const res = await POST(
      req({
        method: "POST",
        auth: AUTH,
        body: { id: "item1", eTag: '"e1"', raw: "{}" },
      }),
    );
    expect(res.status).toBe(200);
    expect(state.reports).toEqual([{ id: "item1", eTag: '"e1"', raw: "{}" }]);
  });

  it("POST 실패 보고도 넘긴다", async () => {
    await POST(
      req({
        method: "POST",
        auth: AUTH,
        body: { id: "item1", error: "타임아웃" },
      }),
    );
    expect(state.reports).toEqual([{ id: "item1", error: "타임아웃" }]);
  });

  it("POST 모양이 틀리면 400", async () => {
    const res = await POST(
      req({ method: "POST", auth: AUTH, body: { id: "item1" } }),
    );
    expect(res.status).toBe(400);
    expect(state.reports).toHaveLength(0);
  });
});
