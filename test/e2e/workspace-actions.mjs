// Follow the actions where they are displayed at the current width.
export async function readerAction(page, name) {
  // The title can arrive before the reader folds the dock into More.
  await page.waitForFunction(() => state.selected && !state.openingFilePath && !state.fileContentReadyPath);
  const button = page.getByRole("button", { name, exact: true });
  if (!await button.isVisible()) await page.locator('.file-menu summary[aria-label="More"]').click();
  await button.click();
}

export async function openFileTree(page) {
  const toggle = page.locator('[data-global-explorer-mode="project"]');
  await toggle.waitFor({ state: "visible" });
  if (await toggle.textContent() === "Files") await toggle.click();
}
