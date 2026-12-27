// EXAMPLE OF FORM: delete this file, numbers.css and checks/numbers.mjs.
// What the reader gets wrong: "I delete a wrong invoice, and its number is free again."
// What they must see: a book. A line gets in, never out. Another line cancels it.
REGION.numbers = (() => {
	const no = (i) => "F-0" + (41 + i), euro = (n) => (n < 0 ? "\u2212" : "") + Math.abs(n) + "\u00A0€";
	const start = () => ({
		drafts: [{ who: "Studio Nord", sum: 90 }, { who: "Café Luna", sum: 60 }],
		book: [{ who: "Café Luna", sum: 240 }, { who: "Studio Nord", sum: 900, by: 3 }, { who: "Atelier Rio", sum: 130, refused: true }, { who: "Studio Nord", sum: -900, cancels: 1 }],
		says: "F-042 said 900 instead of 90. Nobody erased it: F-044 cancels it, and the right one waits in the drafts.",
	});
	const state = (l) => l.cancels != null ? "credit note, cancels " + no(l.cancels) : l.by != null ? "cancelled by " + no(l.by) : l.refused ? "email refused, number kept" : "sent";

	function draw(host) {
		let s = start(), touched = false;
		const drafts = h("div", { cls: "drafts" }), book = h("ol", { cls: "book" }), total = h("b", {}), says = h("p", { "aria-live": "polite" });
		const again = pill("Start again", () => { s = start(); touched = false; paint(); }); again.hidden = true;
		const act = (label, change, cls) => pill(label, () => { const row = change(); touched = true; paint(row); }, cls);
		const send = (d) => () => { s.drafts.splice(s.drafts.indexOf(d), 1); s.book.push({ who: d.who, sum: d.sum }); const i = s.book.length - 1; s.says = "The draft took the next number, " + no(i) + ". It is now locked."; return i; };
		const drop = (d) => () => { s.drafts.splice(s.drafts.indexOf(d), 1); s.says = "The draft is gone. It had no number, so the book has no hole."; };
		const cancel = (i) => () => { const l = s.book[i]; s.book.push({ who: l.who, sum: -l.sum, cancels: i }); l.by = s.book.length - 1; l.refused = false; s.says = no(i) + " stays. " + no(l.by) + " takes the opposite amount: together they make zero."; return l.by; };
		const resend = (i) => () => { s.book[i].refused = false; s.says = "Sent again, with the same number: " + no(i) + "."; return i; };

		function paint(row) {
			drafts.replaceChildren(h("h3", {}, "Drafts"), h("p", { cls: "sub" }, "Yours to change or delete."), ...s.drafts.map((d) => h("div", { cls: "draft" }, h("span", { cls: "none" }, "no number"), h("b", {}, d.who), h("span", { cls: "sum" }, euro(d.sum)), h("div", { cls: "pills" }, act("Send", send(d), "strong"), act("Delete", drop(d))))), s.drafts.length ? "" : h("p", { cls: "sub" }, "No draft left."));
			const n = s.book.length, arcs = s.book.flatMap((l, i) => l.by == null ? [] : [h("path", { d: "M24 " + (i + .5) + "C" + (12 - 4 * (l.by - i)) + " " + (i + .5) + " " + (12 - 4 * (l.by - i)) + " " + (l.by + .5) + " 24 " + (l.by + .5) })]);
			// Equal rows: the arcs are counted in rows, and fit any width.
			book.replaceChildren(h("svg", { viewBox: "0 0 24 " + (n + 1), preserveAspectRatio: "none", "aria-hidden": "true" }, arcs),
				...s.book.map((l, i) => h("li", { cls: (l.by != null ? "off" : "") + (l.cancels != null ? "note" : "") + (i === row ? " new" : ""), tabindex: -1 }, h("b", { cls: "no" }, no(i)), h("span", { cls: "who" }, l.who, h("small", { cls: l.refused ? "bad" : "" }, state(l))), h("span", { cls: "sum" }, euro(l.sum)),
					l.by == null && l.cancels == null && h("span", { cls: "acts live" }, l.refused && act("Send again", resend(i)), act("Cancel", cancel(i))))),
				h("li", { cls: "free" }, h("b", { cls: "no" }, no(n)), h("span", { cls: "who" }, "the next number", h("small", {}, "taken when you press Send"))));
			total.textContent = euro(s.book.reduce((a, l) => a + l.sum, 0)); says.textContent = s.says; again.hidden = !touched;
			if (touched) (row == null ? says : book.children[row + 1]).focus({ preventScroll: true }); // the pressed button is gone
		}
		says.tabIndex = -1;
		host.append(h("div", { cls: "desk" }, drafts, h("div", {}, h("h3", {}, "The book"), h("p", { cls: "sub" }, "Billy's. No hole. Names and amounts are examples."), book, h("p", { cls: "total" }, "Customers owe you (calculated): ", total))), h("div", { cls: "foot" }, says, again));
		paint();
	}

	return {
		lead: "An invoice gets its number when you send it. After that, nobody can change or remove it: you add a line that cancels it.",
		draw,
		text: () => [["You send a draft", "It takes the next number and is locked."], ["You delete a draft", "It had no number: no hole."], ["You cancel a sent invoice", "It stays. A credit note takes the next number, with the opposite amount."], ["The email is refused", "The invoice keeps its number. You send it again."]],
		exact: [
			["Limits and code names", "999 invoices a year.", table([["Number", "Written once, by <code>sendInvoice()</code>. After F-999, sending stops."], ["Credit note", "For the whole invoice only."]])],
			["Not verified", "One case nobody tried.", "<p>What happens to the numbers when the year changes during a send.</p>"],
		],
		mini: () => svg(300, 150, [0, 1, 2, 3].map((i) => [line("M40 " + (30 + i * 30) + "H298", "mini-line"), box(40, 10 + i * 30, 42, 12, i === 3 ? "mini-ink" : "mini-billy"), box(96, 12 + i * 30, [90, 70, 104, 70][i], 8, "mini-fill"), box(262, 12 + i * 30, 34, 8, i % 2 ? "mini-ink" : "mini-fill")]), h("rect", { x: 40, y: 129, width: 42, height: 14, rx: 3, class: "mini-dash" }), line("M34 46C8 46 8 106 34 106", "mini-link")),
	};
})();
