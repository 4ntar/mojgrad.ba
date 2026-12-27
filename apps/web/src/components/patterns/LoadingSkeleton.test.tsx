// The loading state (owner's request of 2026-12-22): skeleton blocks and the wordmark, never the logo or a blank page.
import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RequireAuth } from "@/app/guards";
import { renderWithProviders } from "@/test/render";
import { LoadingSkeleton, SkeletonFrame } from "./LoadingSkeleton";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LoadingSkeleton", () => {
  it("T-LOAD-01 outside a shell draws the whole frame: the wordmark, skeleton blocks and a status for screen readers", () => {
    const { container } = renderWithProviders(<LoadingSkeleton />);
    const status = screen.getByRole("status");
    expect(within(status).getByText("Učitavanje…")).toBeInTheDocument();
    expect(container.textContent).toContain("mojgrad.ba");
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(6);
    // No logo or other picture while loading.
    expect(container.querySelector("svg, img")).toBeNull();
  });

  it("T-LOAD-02 inside a shell fills only the content area: the shell already shows the wordmark", () => {
    const { container } = renderWithProviders(
      <SkeletonFrame frame="page">
        <LoadingSkeleton />
      </SkeletonFrame>,
    );
    expect(within(screen.getByRole("status")).getByText("Učitavanje…")).toBeInTheDocument();
    expect(container.textContent).not.toContain("mojgrad.ba");
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it("T-LOAD-03 a guard waiting for the session shows the skeleton, not a blank page", () => {
    // The session request never answers: the guard stays in its loading state.
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    const { container } = renderWithProviders(<RequireAuth />, { route: "/profil" });
    expect(within(screen.getByRole("status")).getByText("Učitavanje…")).toBeInTheDocument();
    expect(container.textContent).toContain("mojgrad.ba");
  });
});
