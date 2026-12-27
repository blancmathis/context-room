// The shell: map, bar, opening a region, neighbours, back button.
(() => {
	const { regions, threads, neighbours, map, say } = ATLAS, root = document.getElementById("atlas"), pages = new Map();
	const drawn = Object.keys(regions).filter((id) => REGION[id]);
	let here = null, mapScroll = 0;
	document.documentElement.classList.add("js"); root.replaceChildren();
	const go = (id) => (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(id, e.currentTarget); };

	// The small map of the bar comes from map.wide.
	const grid = map.wide.map((r) => r.trim().split(/\s+/)), cw = 52 / grid[0].length, rh = 30 / grid.length;
	const smallMap = () => svg(52, 30, Object.keys(regions).map((id) => {
		const at = grid.flatMap((r, y) => r.flatMap((k, x) => (k === id ? [[x, y]] : []))), xs = at.map((a) => a[0]), ys = at.map((a) => a[1]), x = Math.min(...xs), y = Math.min(...ys);
		const r = box(x * cw + 1, y * rh + 1, (Math.max(...xs) - x + 1) * cw - 2, (Math.max(...ys) - y + 1) * rh - 2, null, 1.4); r.dataset.id = id; return r;
	}));
	const bar = h("nav", { cls: "bar live", "aria-label": say.go, hidden: true }, h("button", { type: "button", cls: "home", onclick: () => open("map") }, smallMap(), say.map), drawn.map((id) => h("button", { type: "button", "data-id": id, onclick: () => open(id) }, regions[id][0])));
	root.append(bar);

	function drawMap(page) {
		let on = null; const cells = {}, areas = (rows) => rows.map((r) => '"' + r + '"').join(" ");
		const plan = h("div", { cls: "plan", style: { "--columns": map.columns, "--wide": areas(map.wide), "--narrow": areas(map.narrow) } }, Object.entries(regions).map(([id, [name, idea]]) => {
			const ready = !!REGION[id], no = h("span", { cls: "stop-no", hidden: true }), says = h("span", { cls: "idea" }, idea);
			const el = h(ready ? "a" : "div", { cls: "cell" + (ready ? "" : " todo"), href: ready ? "#" + id : null, "data-id": id, style: { "grid-area": id }, onclick: ready ? go(id) : null }, ready && h("span", { cls: "mini" }, REGION[id].mini()), h("span", { cls: "name" }, no, h("b", {}, name)), says, !ready && h("em", {}, say.todo));
			cells[id] = { el, no, says }; return el;
		}));
		const follow = (key) => {
			on = on === key ? null : key; const stops = on ? threads[on][1] : [];
			for (const b of list.children) b.setAttribute("aria-pressed", b.dataset.thread === on);
			plan.classList.toggle("following", !!on);
			for (const [id, c] of Object.entries(cells)) { const i = stops.findIndex((s) => s[0] === id); c.el.classList.toggle("stop", i >= 0); c.no.hidden = i < 0; c.no.textContent = i < 0 ? "" : i + 1; c.says.textContent = i < 0 ? regions[id][1] : stops[i][1]; }
		};
		const list = h("div", { cls: "pills", role: "group", "aria-label": say.follow }, Object.entries(threads).map(([key, [name]]) => h("button", { type: "button", cls: "pill", "data-thread": key, "aria-pressed": false, onclick: () => follow(key) }, name)));
		page.append(h("header", { cls: "head" }, h("h1", {}, ATLAS.name), h("p", {}, ATLAS.idea)), h("div", { cls: "threads live" }, h("span", {}, say.follow), list), plan);
	}
	function drawRegion(page, id) {
		const r = REGION[id], drawing = h("div", { cls: "drawing" }), near = (neighbours[id] || []).filter(([k]) => REGION[k]);
		page.append(h("header", { cls: "head" }, h("h2", {}, regions[id][0]), h("p", {}, r.lead)), drawing, exact(r.exact));
		if (near.length) page.append(h("section", { cls: "next" }, h("h3", {}, say.next), h("ul", {}, near.map(([k, why]) => h("li", {}, h("a", { href: "#" + k, onclick: go(k) }, h("b", {}, regions[k][0]), why))))));
		r.draw(drawing); Words.watch(page);
	}

	function open(id, from, quiet) {
		if (!REGION[id]) id = "map";
		if (id === here) return;
		const spot = here === "map" && from?.getBoundingClientRect(), before = here;
		if (here === "map") mapScroll = scrollY;
		here = id; Words.close();
		const isNew = !pages.has(id); if (isNew) { pages.set(id, h("section", { cls: "page " + (id === "map" ? "map" : "r-" + id), id, tabindex: -1 })); root.append(pages.get(id)); }
		const page = pages.get(id);
		for (const [k, p] of pages) p.classList.toggle("on", k === id);
		bar.hidden = id === "map";
		for (const b of bar.querySelectorAll("[data-id]")) { const me = b.dataset.id === id; b.classList.toggle("here", me); if (b.tagName === "BUTTON") me ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); if (me && b.tagName === "BUTTON") bar.scrollLeft = b.offsetLeft + b.offsetWidth > innerWidth ? b.offsetLeft - innerWidth / 3 : 0; }
		if (isNew) id === "map" ? drawMap(page) : drawRegion(page, id); // once visible: a drawing can measure itself
		page.classList.toggle("from-map", !!spot);
		if (spot) { page.style.setProperty("--ox", spot.left + spot.width / 2 - page.offsetLeft + "px"); page.style.setProperty("--oy", spot.top + spot.height / 2 + "px"); }
		scrollTo(0, id === "map" ? mapScroll : 0);
		if (before) page.focus({ preventScroll: true });
		if (before && !quiet) try { history.pushState(null, "", "#" + id); } catch {} // refused in an isolated frame
	}
	const wanted = () => decodeURIComponent(location.hash.slice(1));
	window.atlas = { open, drawn, REGION };
	history.scrollRestoration = "manual";
	addEventListener("popstate", () => open(wanted(), null, true));
	open(wanted(), null, true);
})();
