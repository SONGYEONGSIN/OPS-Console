import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock(
  "next/navigation",
  async () => (await import("./search-params-mock")).navigationModule,
);

import { useDashSelection } from "../_components/dashboard/use-dash-selection";
import { setUrl } from "./search-params-mock";

describe("useDashSelection", () => {
  it("useDashSelection.select 가 tab·sub 를 replaceState", () => {
    setUrl("?week=2026-11-30");
    const { result } = renderHook(() => useDashSelection());
    expect(result.current.area).toBe("application");
    expect(result.current.sub).toBe("running");

    act(() => {
      result.current.select("pims", "nextWeek");
    });
    expect(window.location.search).toBe(
      "?week=2026-11-30&tab=pims&sub=nextWeek",
    );
    expect(result.current.area).toBe("pims");
    expect(result.current.sub).toBe("nextWeek");
  });
});
