// Local news (docs/TESTING.md §6.2, adapted to owner decision Q4: no external feeds, so no mock source and
// no stale state). What exists is tested: the demo news and official announcements, without demo labels since the
// owner's decision of 2026-12-22, on the notice board
// since Phase 14.3 (its tab in the URL), and an announcement published in the workspace appearing for citizens
// and disappearing when taken down.
import { asUser, runToken } from "./support/api.ts";
import { expect, test } from "./support/test.ts";

test.skip(({ isMobile }) => isMobile, "covered once, on desktop");

test("T-NEWS-E2E-01 news and announcements carry no demo labels; the tab lives in the URL", async ({ page }) => {
  await page.goto("/sarajevo/oglasna-ploca");
  const main = page.getByRole("main");
  const items = main.getByRole("article");
  const labels = /\bDemo\b|Simulacija|izmišljen/;
  await expect(items.first()).toBeVisible();
  await expect(main).not.toContainText(labels);

  await page.getByRole("radio", { name: "Vijesti" }).click();
  await expect(page).toHaveURL(/prikaz=vijesti/);
  await expect(page.getByText("Vanjski izvori vijesti trenutno nisu uključeni.")).toBeVisible();
  await expect(items.first()).toContainText("MojGrad.ba vijesti");
  await expect(main).not.toContainText(labels);

  await page.getByRole("radio", { name: "Obavještenja" }).click();
  await expect(page).toHaveURL(/\/sarajevo\/oglasna-ploca$/);
  await expect(items.first()).toBeVisible();
});

test("T-NEWS-E2E-02 an announcement published by staff reaches the city's board and the institution profile", async ({ page, browser }) => {
  const title = `Zatvaranje ulice zbog radova na vodovodu (${runToken()})`;
  // The officer works in a second browser; the test's own page is the citizen (snapshots on failure show it).
  const staff = await asUser(browser, "mirza.delic@demo.mojgrad.local");
  await staff.page.goto("/radni-prostor/obavjestenja");
  await staff.page.getByRole("button", { name: "Novo obavještenje" }).click();
  const editor = staff.page.getByRole("dialog");
  await editor.getByLabel("Vrsta").selectOption({ label: "Zatvaranje saobraćajnice" });
  await editor.getByLabel("Naslov").fill(title);
  await editor.getByLabel("Tekst obavještenja").fill("Ulica će biti zatvorena za saobraćaj dok traju radovi na zamjeni vodovodne cijevi.");
  await editor.getByLabel("Područje (ulica ili naselje)").fill("Titova");
  await editor.getByRole("checkbox", { name: "Objavi odmah" }).check();
  await editor.getByRole("button", { name: "Sačuvaj" }).click();
  await expect(staff.page.getByText("Obavještenje je objavljeno.")).toBeVisible();

  // Without dates it belongs with the other announcements.
  await page.goto("/sarajevo/oglasna-ploca");
  await expect(page.getByRole("region", { name: "Ostala obavještenja" }).getByRole("article").filter({ hasText: title })).toBeVisible();
  await page.goto("/institucije/gradska-uprava-sarajevo");
  const profileAnnouncements = page.getByRole("region", { name: "Obavještenja" });
  await expect(profileAnnouncements.getByRole("article").filter({ hasText: title })).toBeVisible();

  // Taken down: gone for citizens.
  const card = staff.page.getByRole("listitem").filter({ hasText: title });
  await card.getByRole("button", { name: "Povuci objavu" }).click();
  await staff.page.getByRole("alertdialog").getByRole("button", { name: "Povuci objavu" }).click();
  await expect(staff.page.getByText("Obavještenje je povučeno.")).toBeVisible();
  await staff.context.close();
  await page.goto("/sarajevo/oglasna-ploca");
  await expect(page.getByRole("main").getByRole("article").first()).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});
