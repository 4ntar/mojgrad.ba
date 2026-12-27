import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import "@/i18n";
import { DevMailboxHint } from "./DevMailboxHint";

/** The hint with /meta already cached (no network): `devMailbox` is set only by a development server using Mailpit. */
function renderHint(devMailbox: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["meta"], { apiVersion: "1", demoMode: false, mailEnabled: true, googleSignIn: false, airQuality: false, devMailbox });
  return render(
    <QueryClientProvider client={client}>
      <DevMailboxHint />
    </QueryClientProvider>,
  );
}

describe("the Mailpit hint on the sign-up and password screens", () => {
  it("T-MAIL-10 says where a development server's e-mail is, and opens Mailpit in a new tab", () => {
    renderHint("http://localhost:8025");
    expect(screen.getByText(/e-mailovi ne stižu u pravi sandučić/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Otvori Mailpit" });
    expect(link).toHaveAttribute("href", "http://localhost:8025");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("T-MAIL-10 shows nothing where e-mail reaches real inboxes", () => {
    const { container } = renderHint(null);
    expect(container).toBeEmptyDOMElement();
  });
});
