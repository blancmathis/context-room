// Real presses, checks/<id>.mjs included. node check.mjs [chromium|webkit]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ATLAS } from "./atlas.config.mjs";
import { HERE, args, launch } from "./tools.mjs";

const FILE = join(HERE, ATLAS.file), URL_ = pathToFileURL(FILE).href, { regions, threads } = ATLAS, tag = (id) => '[data-id="' + id + '"]';
let failed = 0;
for (const name of args.length ? args : ["chromium", "webkit"]) {
	const browser = await launch(name), errors = []; let good = 0, total = 0;
	const ok = (what, value) => { total++; value ? good++ : console.log("  FAILED  " + what); };
	const watch = (page) => { page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && errors.push(m.text())); page.on("request", (r) => /^https?:/.test(r.url()) && errors.push("network: " + r.url())); };

	// 1. The page.
	const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }); watch(page);
	await page.goto(URL_);
	const ids = await page.evaluate(() => atlas.drawn), shown = () => page.evaluate(() => document.querySelector(".page.on").id), settle = () => new Promise((r) => setTimeout(r, 500)), press = async (l) => { await l.click(); await settle(); };
	const own = {}; for (const id of ids) { const f = join(HERE, "checks", id + ".mjs"); ok(id + " has its own checks", existsSync(f)); if (existsSync(f)) own[id] = (await import(pathToFileURL(f).href)).default; }
	ok("the tests are silent", await page.evaluate(() => window.__muted === true));
	ok("opens on the map", await shown() === "map" && await page.locator(".cell").count() === Object.keys(regions).length);
	ok("the whole map fits one screen", await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
	for (const [thread, stops] of Object.values(threads)) { const b = page.getByRole("button", { name: thread }); await b.click(); ok("thread: " + thread, await page.locator(".cell.stop").count() === stops.length); await b.click(); ok(thread + " off", await page.locator(".cell.stop").count() === 0); }
	await page.locator("a.cell").first().focus(); await page.keyboard.press("Enter"); await settle(); ok("a region opens from the keyboard", await shown() !== "map"); await page.goBack(); await settle();
	for (const id of ids) {
		const root = page.locator("#" + id);
		await press(page.locator("a.cell" + tag(id))); ok(id + ": opens from the map", await shown() === id && await root.locator("h2").innerText() === regions[id][0]);
		await page.goBack(); await settle(); ok(id + ": back", await shown() === "map"); await page.goForward(); await settle(); ok(id + ": forward", await shown() === id);
		await own[id]?.({ page, root, ok: (w, v) => ok(id + ": " + w, v) });
		for (const row of await root.locator(".exact details").all()) { await row.locator("summary").click(); ok(id + ": exact row opens", await row.locator(".in").isVisible()); }
		const word = root.locator("dfn").first(); if (await word.count()) { await word.click(); ok(id + ": a word opens", await page.locator(".bubble").isVisible()); await page.keyboard.press("Escape"); }
		const near = root.locator(".next a"); if (await near.count()) { await press(near.first()); ok(id + ": a neighbour opens", await shown() !== id); }
		await press(page.locator(".bar .home")); ok(id + ": home", await shown() === "map");
	}
	for (const id of ids) { await page.evaluate((x) => atlas.open(x), ids.find((x) => x !== id) || id); await press(page.locator(".bar button" + tag(id))); ok("bar: " + id, await shown() === id); }
	await page.close();

	// 2. Three widths, light and dark: scroll, targets, text size, contrast.
	for (const width of [1400, 780, 390]) for (const colorScheme of ["light", "dark"]) {
		const p = await browser.newPage({ viewport: { width, height: 860 }, colorScheme, reducedMotion: "reduce" }); watch(p); await p.goto(URL_);
		for (const id of ["map", ...ids]) {
			await p.evaluate((x) => { atlas.open(x); document.querySelectorAll(".page.on details").forEach((d) => (d.open = true)); }, id); await p.waitForTimeout(120);
			const r = await p.evaluate(() => {
				const see = (el) => el.getClientRects().length > 0, all = [...document.querySelectorAll(".bar *, .page.on *")].filter(see);
				return { over: document.documentElement.scrollWidth - innerWidth,
					small: all.filter((el) => el.matches("button,summary,input,.cell,.next a") && el.getBoundingClientRect().height < 43.5).map((el) => el.textContent || el.tagName),
					tiny: all.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(el).fontSize) < 13).map((el) => el.textContent) };
			});
			const at = " " + id + " " + width + " " + colorScheme;
			ok("scroll" + at + " " + r.over, r.over <= 0); ok("under 44 px" + at + " " + r.small, !r.small.length); ok("under 13 px" + at + " " + r.tiny, !r.tiny.length);
		}
		if (width === 1400) for (const [pair, ratio] of await p.evaluate(() => {
			const probe = document.createElement("i"), cv = document.createElement("canvas").getContext("2d"); document.body.append(probe);
			const lum = (v) => { probe.style.color = "var(--" + v + ")"; cv.fillStyle = getComputedStyle(probe).color; cv.fillRect(0, 0, 1, 1); const [r, g, b] = [...cv.getImageData(0, 0, 1, 1).data].map((c) => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
			// Add your actors here.
			const texts = ["ink", "text", "soft", "billy", "customer", "you", "good", "bad"], pairs = [["on-accent", "accent"], ["back", "ink"], ...["back", "paper", "hollow"].flatMap((b) => texts.map((t) => [t, b]))];
			return pairs.map(([a, b]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return [a + " on " + b, (x + .05) / (y + .05)]; });
		})) ok("contrast " + colorScheme + " " + pair + " " + ratio.toFixed(2), ratio >= 4.5);
		await p.close();
	}

	// 3. In a sandboxed frame, wide and narrow.
	for (const width of [1280, 520]) {
		const p = await browser.newPage({ viewport: { width, height: 860 } }); watch(p);
		await p.setContent('<iframe sandbox="allow-scripts" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe>');
		await p.evaluate((s) => { document.querySelector("iframe").srcdoc = s; }, readFileSync(FILE, "utf8"));
		const f = p.frameLocator("iframe"); await f.locator(".cell").first().waitFor();
		for (const id of ids) {
			const root = f.locator("#" + id); await press(f.locator("a.cell" + tag(id))); ok("frame " + width + ": enters " + id, await root.isVisible());
			await own[id]?.({ page: p, root, ok: (w, v) => ok("frame " + width + ", " + id + ": " + w, v) });
			await press(f.locator(".bar .home")); ok("frame " + width + ": leaves " + id, await f.locator("#map").isVisible());
		}
		await p.close();
	}

	// 4. With no script.
	for (const width of [900, 390]) {
		const c = await browser.newContext({ javaScriptEnabled: false, viewport: { width, height: 860 } }), p = await c.newPage(); await p.goto(URL_);
		ok("frozen text up to date (node freeze.mjs)", await p.locator("#atlas").getAttribute("data-frozen") === "ok");
		for (const id of ids) ok("no script " + width + ": reads " + id, await p.locator("#" + id + " h2").isVisible() && await p.locator("#" + id + " .drawing").isVisible() && await p.locator("#" + id + " .cases dt").count() > 1);
		ok("no script " + width + ": no dead control", await p.locator("button:visible, input:visible").count() === 0);
		const wide = await p.locator("body").evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("no script " + width + ": no sideways scroll " + wide, wide <= 0);
		await c.close();
	}
	await browser.close();
	ok("no error, no network: " + [...new Set(errors)].join(" | "), !errors.length);
	console.log(name + ": " + good + "/" + total); if (good < total) failed++;
}
process.exit(failed ? 1 : 0);
