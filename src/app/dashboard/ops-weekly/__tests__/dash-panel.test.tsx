import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import {
  DASH_PANEL_CLASS,
  DashPanelHead,
  DashScroll,
} from "../_components/dashboard/dash-panel";

afterEach(cleanup);

describe("dash-panel", () => {
  it("패널은 줄 높이를 채우는 세로 흐름", () => {
    expect(DASH_PANEL_CLASS).toMatch(/\bh-full\b/);
    expect(DASH_PANEL_CLASS).toMatch(/\bflex-col\b/);
  });

  it("머리줄 — 제목 h2(카드는 h3) + 오른쪽 보조", () => {
    render(
      <>
        <DashPanelHead title="다음 주 계획">
          <span>2건</span>
        </DashPanelHead>
        <DashPanelHead title="원서접수" level={3} />
      </>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "다음 주 계획" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "원서접수" })).toBeInTheDocument();
    expect(screen.getByText("2건")).toBeInTheDocument();
  });

  it("본문은 남은 높이를 채우고 안에서 스크롤", () => {
    render(<DashScroll>내용</DashScroll>);
    const el = screen.getByText("내용");
    expect(el).toHaveAttribute("data-dash-scroll");
    expect(el.className).toMatch(/overflow-auto/);
    expect(el.className).toMatch(/flex-1/);
  });
});
