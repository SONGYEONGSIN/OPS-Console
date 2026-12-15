import { describe, expect, it, vi } from "vitest";
import { recipientWarning, type RecipientOperator } from "../roster";

// 정책 집합만 바꾼다 — canViewMenu 는 그대로 타야 판정 경로를 검증한다.
vi.mock("@/app/dashboard/_data/sidebar-helpers", async (orig) => ({
  ...(await orig<typeof import("@/app/dashboard/_data/sidebar-helpers")>()),
  NO_VIEWER_MENU_SLUGS: new Set(["internal-admin", "ops-weekly"]),
}));

const op = (over: Partial<RecipientOperator> = {}): RecipientOperator => ({
  email: "r@x",
  status: "active",
  permission: "member",
  allowed_menus: [],
  ...over,
});

describe("recipientWarning — viewer 제외 정책", () => {
  it("allowed_menus 에 없는 viewer 는 no-menu, 있으면 통과, member·admin 은 통과", () => {
    expect(
      recipientWarning(
        op({ permission: "viewer", allowed_menus: ["receivables"] }),
      ),
    ).toBe("no-menu");
    expect(
      recipientWarning(
        op({ permission: "viewer", allowed_menus: ["ops-weekly"] }),
      ),
    ).toBeNull();
    expect(
      recipientWarning(
        op({ permission: "member", allowed_menus: ["receivables"] }),
      ),
    ).toBeNull();
    expect(
      recipientWarning(op({ permission: "admin", allowed_menus: [] })),
    ).toBeNull();
  });
});
