import { describe, it, expect, vi, beforeEach } from "vitest";

type Filter = [string, string, unknown];
type Update = { payload: Record<string, unknown>; filters: Filter[] };

const state = {
  row: null as Record<string, unknown> | null,
  updates: [] as Update[],
  calls: [] as string[],
  meta: [] as { parentPath: string; eTag: string }[],
  copy: { ok: true } as { ok: true } | { ok: false; error: string },
  download: { ok: true, bytes: Buffer.from("pdf"), eTag: '"e1"' } as
    { ok: true; bytes: Buffer; eTag: string } | { ok: false; error: string },
  replace: { ok: true, eTag: '"e2"' } as
    | { ok: true; eTag: string }
    | { ok: false; error: string; conflict?: boolean },
  move: { ok: true } as { ok: true } | { ok: false; error: string },
  args: {} as Record<string, unknown[]>,
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let current: Update | null = null;
      const filters: Filter[] = [];
      const chain = {
        select: () => chain,
        update: (payload: Record<string, unknown>) => {
          current = { payload, filters };
          state.updates.push(current);
          return chain;
        },
        eq: (col: string, v: unknown) => {
          filters.push(["eq", col, v]);
          return chain;
        },
        maybeSingle: () => Promise.resolve({ data: state.row, error: null }),
        then: (r: (v: { error: null }) => unknown) => r({ error: null }),
      };
      return chain;
    },
  }),
}));

vi.mock("@/lib/microsoft/drive-items", () => {
  const rec =
    <T>(name: string, result: () => T) =>
    (...a: unknown[]) => {
      state.calls.push(name);
      state.args[name] = a;
      return Promise.resolve(result());
    };
  return {
    uploadBytesToPath: rec("archive", () => state.copy),
    downloadItem: rec("download", () => state.download),
    replaceContent: rec("replace", () => state.replace),
    moveItem: rec("move", () => state.move),
    getItemMeta: rec("meta", () => {
      const m = state.meta.shift();
      return m
        ? {
            ok: true,
            item: { id: "item1", name: "a.pdf", size: 1, webUrl: "", ...m },
          }
        : { ok: false, error: "meta 없음" };
    }),
  };
});

vi.mock("../reorder", () => ({
  reorderPdf: (bytes: Uint8Array, order: number[], expected?: number) => {
    state.calls.push("reorder");
    state.args.reorder = [bytes, order, expected];
    return Promise.resolve(new Uint8Array([9, 9]));
  },
}));

const { processVerifyReport } = await import("../verify-flow");

const DOCS = "내부관리자/01. SMS 발신번호 사전등록/03. 학교별 제출 서류";
const DONE =
  "내부관리자/01. SMS 발신번호 사전등록/03. 학교별 제출 서류/완료/검토완료";
const NOW = new Date("2026-12-10T03:00:00Z"); // KST 2026-12-10 12:00

const line = (
  page: number,
  kind: string,
  issueDate: string | null = null,
  bothSeals = false,
) => JSON.stringify({ page, kind, issueDate, bothSeals });

/** 기준 순서 그대로인 통과 원문 */
const okRaw = [
  line(1, "위임장"),
  line(2, "신청서"),
  line(3, "법인인감증명서", "2026-11-01"),
  line(4, "사업자등록증"),
  line(5, "이용증명원", "2026-12-01"),
  line(6, "신분증"),
  line(7, "재직증명서", "2026-11-20"),
  line(8, "위탁계약서", null, true),
].join("\n");

/** 위임장·신청서 순서가 바뀐 통과 원문 */
const swappedRaw = [
  line(1, "신청서"),
  line(2, "위임장"),
  line(3, "법인인감증명서", "2026-11-01"),
  line(4, "사업자등록증"),
  line(5, "이용증명원", "2026-12-01"),
  line(6, "신분증"),
  line(7, "재직증명서", "2026-11-20"),
  line(8, "위탁계약서", null, true),
].join("\n");

const last = () => state.updates[state.updates.length - 1].payload;

describe("processVerifyReport", () => {
  beforeEach(() => {
    process.env.SHAREPOINT_DRIVE_ID = "drive1";
    state.row = {
      drive_item_id: "item1",
      file_name: "가나대학교.pdf",
      status: "verifying",
    };
    state.updates = [];
    state.calls = [];
    state.args = {};
    state.meta = [];
    state.copy = { ok: true };
    state.download = { ok: true, bytes: Buffer.from("pdf"), eTag: '"e1"' };
    state.replace = { ok: true, eTag: '"e2"' };
    state.move = { ok: true };
  });

  it("verifying 이 아닌 행이면 받지 않는다", async () => {
    state.row = { ...state.row, status: "queued" };
    const r = await processVerifyReport(
      { id: "item1", eTag: '"e1"', raw: okRaw },
      NOW,
    );
    expect(r.ok).toBe(false);
    expect(state.updates).toHaveLength(0);
  });

  it("없는 행이면 받지 않는다", async () => {
    state.row = null;
    const r = await processVerifyReport(
      { id: "nope", eTag: '"e1"', raw: okRaw },
      NOW,
    );
    expect(r.ok).toBe(false);
  });

  it("폴러 실패 보고 → failed + 판독 실패 문구", async () => {
    await processVerifyReport(
      { id: "item1", error: "10분을 넘겨 중단했습니다" },
      NOW,
    );
    expect(last()).toMatchObject({
      status: "failed",
      error: "판독 실패: 10분을 넘겨 중단했습니다",
    });
  });

  it("원문을 못 읽으면 failed", async () => {
    await processVerifyReport(
      { id: "item1", eTag: '"e1"', raw: "모르겠습니다" },
      NOW,
    );
    expect(last()).toMatchObject({
      status: "failed",
      error: "판독 결과를 읽지 못했습니다",
    });
  });

  it("실패 판정 → failed + verify_result 저장, Graph 는 안 건드린다", async () => {
    const raw = okRaw.replace(
      line(5, "이용증명원", "2026-12-01"),
      line(5, "이용증명원", "2026-10-01"),
    );
    await processVerifyReport({ id: "item1", eTag: '"e1"', raw }, NOW);
    const p = last();
    expect(p.status).toBe("failed");
    const vr = p.verify_result as {
      judgement: { verdict: string; failures: string[] };
    };
    expect(vr.judgement.verdict).toBe("failed");
    expect(vr.judgement.failures.join()).toContain("이용증명원");
    expect(state.calls).toEqual([]);
  });

  it("통과·재정렬 없음 → passed + 검토완료로 이동, 이동 뒤 eTag 를 저장", async () => {
    state.meta = [
      { parentPath: DOCS, eTag: '"e1"' },
      { parentPath: DONE, eTag: '"e1-moved"' },
    ];
    await processVerifyReport({ id: "item1", eTag: '"e1"', raw: okRaw }, NOW);
    expect(state.calls).not.toContain("copy");
    expect(state.calls).not.toContain("replace");
    expect(state.calls).toContain("move");
    expect(state.args.move).toEqual(["drive1", "item1", DONE]);
    const p = last();
    expect(p).toMatchObject({
      status: "passed",
      verified_etag: '"e1-moved"',
      error: null,
    });
    expect(p.verified_at).toBe(NOW.toISOString());
    expect(p.verify_result).toMatchObject({ readAt: NOW.toISOString() });
  });

  it("이동 전에 파일이 바뀌었으면(eTag) 옮기지 않고 failed — 판독 안 한 내용이 통과로 굳지 않게", async () => {
    state.meta = [{ parentPath: DOCS, eTag: '"e2"' }];
    await processVerifyReport({ id: "item1", eTag: '"e1"', raw: okRaw }, NOW);
    expect(state.calls).not.toContain("move");
    expect(last()).toMatchObject({
      status: "failed",
      error: "판독 중 파일이 바뀌었습니다 — 다시 검증하세요",
    });
  });

  it("이미 검토완료 폴더면 옮기지 않고 보고된 eTag 를 저장", async () => {
    state.meta = [{ parentPath: DONE, eTag: '"e1"' }];
    await processVerifyReport({ id: "item1", eTag: '"e1"', raw: okRaw }, NOW);
    expect(state.calls).not.toContain("move");
    expect(last()).toMatchObject({ status: "passed", verified_etag: '"e1"' });
  });

  it("이동 실패 → passed 유지, error 에 이동 실패", async () => {
    state.meta = [{ parentPath: DOCS, eTag: '"e1"' }];
    state.move = { ok: false, error: "403" };
    await processVerifyReport({ id: "item1", eTag: '"e1"', raw: okRaw }, NOW);
    const p = last();
    expect(p.status).toBe("passed");
    expect(p.verified_etag).toBe('"e1"');
    expect(String(p.error)).toContain("검토완료 폴더로 옮기지 못했습니다");
  });

  it("통과·재정렬 → 원본 복사 → 받기 → 재정렬 → If-Match 덮어쓰기 → passed(새 eTag)", async () => {
    state.meta = [{ parentPath: DONE, eTag: '"e2"' }];
    await processVerifyReport(
      { id: "item1", eTag: '"e1"', raw: swappedRaw },
      NOW,
    );
    // 원본은 받은 바이트 그대로 올린다 — 비동기 복사는 덮어쓴 뒤 내용을 뜰 수 있다
    expect(state.calls.slice(0, 4)).toEqual([
      "download",
      "archive",
      "reorder",
      "replace",
    ]);
    expect(state.args.archive).toEqual([
      "drive1",
      "내부관리자/01. SMS 발신번호 사전등록/99. 이전 자료/제출서류 원본",
      "20261210_가나대학교.pdf",
      Buffer.from("pdf"),
    ]);
    expect(state.args.reorder[1]).toEqual([2, 1, 3, 4, 5, 6, 7, 8]);
    // 판독한 쪽 수와 실제 PDF 쪽 수가 다르면 재정렬이 쪽을 지우므로 대조한다
    expect(state.args.reorder[2]).toBe(8);
    expect(state.args.replace[0]).toBe("drive1");
    expect(state.args.replace[1]).toBe("item1");
    expect(state.args.replace[3]).toBe('"e1"');
    expect(last()).toMatchObject({ status: "passed", verified_etag: '"e2"' });
  });

  it("덮어쓰기 412 → failed, 다시 검증 문구", async () => {
    state.replace = { ok: false, error: "412", conflict: true };
    await processVerifyReport(
      { id: "item1", eTag: '"e1"', raw: swappedRaw },
      NOW,
    );
    expect(last()).toMatchObject({
      status: "failed",
      error: "판독 중 파일이 바뀌었습니다 — 다시 검증하세요",
    });
    expect(state.calls).not.toContain("move");
  });

  it("받은 파일의 eTag 가 판독한 것과 다르면 보관·덮어쓰기 없이 failed", async () => {
    state.download = { ok: true, bytes: Buffer.from("pdf"), eTag: '"e9"' };
    await processVerifyReport(
      { id: "item1", eTag: '"e1"', raw: swappedRaw },
      NOW,
    );
    expect(state.calls).not.toContain("archive");
    expect(state.calls).not.toContain("replace");
    expect(last()).toMatchObject({
      status: "failed",
      error: "판독 중 파일이 바뀌었습니다 — 다시 검증하세요",
    });
  });

  it("원본 보관 실패면 덮어쓰지 않는다", async () => {
    state.copy = { ok: false, error: "500" };
    await processVerifyReport(
      { id: "item1", eTag: '"e1"', raw: swappedRaw },
      NOW,
    );
    expect(state.calls).not.toContain("replace");
    expect(last().status).toBe("failed");
  });

  it("상태 갱신은 verifying 일 때만 (조건부)", async () => {
    state.meta = [{ parentPath: DONE, eTag: '"e1"' }];
    await processVerifyReport({ id: "item1", eTag: '"e1"', raw: okRaw }, NOW);
    for (const u of state.updates) {
      expect(u.filters).toContainEqual(["eq", "drive_item_id", "item1"]);
      expect(u.filters).toContainEqual(["eq", "status", "verifying"]);
    }
  });
});
