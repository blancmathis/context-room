// Writes each region at rest into the page: what is read with no script. Builds, freezes, builds again.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ATLAS } from "./atlas.config.mjs";
import { HERE, launch } from "./tools.mjs";

const build = (...more) => execFileSync(process.execPath, [join(HERE, "build.mjs"), ...process.argv.slice(2), ...more], { stdio: "inherit" });
build("--fresh");
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1180, height: 900 }, reducedMotion: "reduce" });
await page.goto(pathToFileURL(join(HERE, ATLAS.file)).href);
const html = await page.evaluate(async () => {
	const wait = () => new Promise((r) => setTimeout(r, 200)), dl = (rows) => { const d = document.createElement("dl"); d.className = "cases"; for (const [a, b] of rows) { const w = document.createElement("div"), t = document.createElement("dt"), x = document.createElement("dd"); t.textContent = a; x.textContent = b; w.append(t, x); d.append(w); } return d; };
	let out = "";
	for (const id of ["map", ...atlas.drawn]) {
		atlas.open(id); await wait();
		const c = document.getElementById(id).cloneNode(true);
		c.classList.remove("on", "from-map"); c.removeAttribute("tabindex"); c.removeAttribute("style");
		c.querySelectorAll(".live,[hidden]").forEach((n) => n.remove());		c.querySelectorAll("dfn").forEach((n) => n.replaceWith(...n.childNodes));
		c.querySelectorAll("button").forEach((n) => { const d = document.createElement("div"); d.className = n.className; d.append(...n.childNodes); n.replaceWith(d); });
		c.querySelectorAll("[aria-live],[tabindex]").forEach((n) => { n.removeAttribute("aria-live"); n.removeAttribute("tabindex"); });
		if (id !== "map") c.querySelector(".drawing").after(dl(atlas.REGION[id].text()));
		c.normalize(); out += c.outerHTML + "\n";
	}
	if (ATLAS.words.length) { const s = document.createElement("section"), t = document.createElement("h2"); s.className = "page"; t.textContent = ATLAS.say.words; s.append(t, dl(ATLAS.words)); out += s.outerHTML + "\n"; }
	return "<!--" + document.getElementById("atlas").dataset.stamp + "-->\n" + out;
});
await browser.close();
writeFileSync(join(HERE, "frozen.html"), html);
console.log("frozen.html", Buffer.byteLength(html), "bytes");
build();
