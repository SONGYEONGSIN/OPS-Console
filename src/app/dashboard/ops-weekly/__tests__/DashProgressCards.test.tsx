import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import {
  DashTeamProgress,
  DashDayChart,
} from "../_components/dashboard/DashProgressCards";

afterEach(cleanup);

describe("DashTeamProgress", () => {
  it("제출 진행 '운영1팀 3/5'", () => {
    render(
      <DashTeamProgress
        teams={[
          { team: "운영1팀", submitted: 3, total: 5 },
          { team: "운영2팀", submitted: 0, total: 0 },
        ]}
      />,
    );
    const bar = screen.getByRole("progressbar", { name: "운영1팀 3/5" });
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemax")).toBe("5");
    expect(screen.getByText("운영1팀")).toBeTruthy();
    expect(screen.getByText("3/5")).toBeTruthy();
    // 명단이 빈 팀도 0/0 으로 남는다 — 지우면 팀이 사라진 것처럼 보인다.
    expect(
      screen.getByRole("progressbar", { name: "운영2팀 0/0" }),
    ).toBeTruthy();
  });
});

describe("DashDayChart", () => {
  it("요일 막대에 '월 12/7' 라벨과 숫자", () => {
    render(
      <DashDayChart
        days={[
          { ymd: "2026-12-07", label: "월 12/7", opening: 6, closing: 2 },
          { ymd: "2026-12-08", label: "화 12/8", opening: 0, closing: 9 },
        ]}
      />,
    );
    expect(screen.getByText("월 12/7")).toBeTruthy();
    expect(screen.getByText("화 12/8")).toBeTruthy();
    expect(screen.getByText("6")).toBeTruthy();
    expect(screen.getByText("9")).toBeTruthy();
    expect(screen.getByLabelText("월 12/7 오픈 6건")).toBeTruthy();
    expect(screen.getByLabelText("화 12/8 마감 9건")).toBeTruthy();
  });

  it("막대 높이는 최대값 대비 — 최대 막대가 가득, 0 은 비어 있다", () => {
    render(
      <DashDayChart
        days={[{ ymd: "2026-12-07", label: "월 12/7", opening: 0, closing: 4 }]}
      />,
    );
    expect(screen.getByLabelText("월 12/7 마감 4건").className).toContain(
      "h-[100%]",
    );
    expect(screen.getByLabelText("월 12/7 오픈 0건").className).toContain(
      "h-[0%]",
    );
  });
});
