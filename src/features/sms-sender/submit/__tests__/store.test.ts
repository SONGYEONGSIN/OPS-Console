import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
const calls: { select?: string; update?: unknown; eqs: [string, unknown][] } = {
  eqs: [],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const chain = {
        select: (cols: string) => {
          calls.select = cols;
          return Object.assign(
            Promise.resolve({ data: [{ drive_item_id: "A" }], error: null }),
            chain,
          );
        },
        update: (v: unknown) => {
          calls.update = v;
          return chain;
        },
        eq: (c: string, v: unknown) => {
          calls.eqs.push([c, v]);
          return chain;
        },
      };
      return chain;
    },
  }),
}));

import { loadSubmissionRows, claimForSending } from "../store";

describe("store", () => {
  it("목록은 멈춤 판정에 쓰는 updated_at·claimed_at 도 읽는다", async () => {
    await loadSubmissionRows();
    expect(calls.select).toContain("updated_at");
    expect(calls.select).toContain("claimed_at");
  });

  it("발송 선점은 passed 일 때만 sending 으로 바꾼다", async () => {
    calls.eqs = [];
    expect(await claimForSending("A")).toBe(true);
    expect(calls.update).toMatchObject({ status: "sending" });
    expect(calls.eqs).toContainEqual(["status", "passed"]);
    expect(calls.eqs).toContainEqual(["drive_item_id", "A"]);
  });
});
