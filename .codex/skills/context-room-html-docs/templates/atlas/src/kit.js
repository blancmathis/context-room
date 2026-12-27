// Shared tools. A region adds itself to REGION and uses only what is here.
const REGION = {};

// h("p", { cls: "x", onclick: f, style: { left: "4%" } }, child, [more]) makes an element. SVG tags work too.
const SVG_TAGS = new Set("svg path g circle rect line text tspan polygon defs use clipPath ellipse mask pattern".split(" "));
const h = (tag, attrs = {}, ...kids) => {
	const el = SVG_TAGS.has(tag) ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		const aria = k.startsWith("aria-");
		if (v == null || (v === false && !aria)) continue;
		if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
		else if (k === "html") el.innerHTML = v; // only with text you wrote
		else if (k === "style") for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b);
		else el.setAttribute(k === "cls" ? "class" : k, v === true && !aria ? "" : v);
	}
	el.append(...kids.flat(9).filter((x) => x != null && x !== false));
	return el;
};

// For miniatures: a box in units, then shapes with a class (.mini-* in shell.css).
const svg = (w, height, ...kids) => h("svg", { viewBox: "0 0 " + w + " " + height, "aria-hidden": "true" }, ...kids);
const box = (x, y, w, height, cls, r = 3) => h("rect", { x, y, width: w, height, rx: r, class: cls });
const dot = (cx, cy, r, cls) => h("circle", { cx, cy, r, class: cls });
const line = (d, cls) => h("path", { d, class: cls });

// A button that needs the script: "live" keeps it out of the frozen text.
const pill = (label, onclick, cls = "") => h("button", { type: "button", cls: "pill live " + cls, onclick }, label);
const table = (rows) => "<table>" + rows.map(([a, b]) => "<tr><th scope='row'>" + a + "</th><td>" + b + "</td></tr>").join("") + "</table>";
const exact = (rows) => h("div", { cls: "exact" }, rows.map(([title, short, html]) => h("details", {}, h("summary", {}, h("b", {}, title), h("span", {}, short)), h("div", { cls: "in", html }))));
