// Pictures to look at, in out/. node shots.mjs [region ...] [--press "Button name"] ...
// 1400, 780 and 390 px, light and dark. --press shows a state: a failure, an end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ATLAS } from "./atlas.config.mjs";
import { HERE, args, launch } from "./tools.mjs";

const press = [], only = [];
for (let i = 0; i < args.length; i++) args[i] === "--press" ? press.push(args[++i]) : only.push(args[i]);
mkdirSync(join(HERE, "out"), { recursive: true });
const browser = await launch(); let bad = 0;
for (const width of [1400, 780, 390]) for (const colorScheme of ["light", "dark"]) {
	const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme, reducedMotion: "reduce" });
	page.on("pageerror", (e) => { bad++; console.log("ERROR", e.message); });
	await page.goto(pathToFileURL(join(HERE, ATLAS.file)).href);
	for (const id of only.length ? only : ["map", ...(await page.evaluate(() => atlas.drawn))]) {
		await page.evaluate((x) => atlas.open(x), id);
		for (const name of press) await page.locator("#" + id).getByRole("button", { name, exact: true }).first().click();
		await page.waitForTimeout(150);
		const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
		if (over > 0) { bad++; console.log("SIDEWAYS SCROLL", id, width, over + " px"); }
		await page.screenshot({ path: join(HERE, "out", [id, press.length ? "pressed" : "", width, colorScheme].filter(Boolean).join("-") + ".png"), fullPage: true });
	}
	await page.close();
}
await browser.close();
console.log("Pictures in out/.", bad ? bad + " problem(s)" : "No sideways scroll, no error.");
process.exit(bad ? 1 : 0);
