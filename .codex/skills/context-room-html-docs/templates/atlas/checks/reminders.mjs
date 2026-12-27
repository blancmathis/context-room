// EXAMPLE: delete with src/regions/reminders.js. Real key presses on the only control.
export default async ({ root, page, ok }) => {
	const end = (way) => root.locator("[data-way=" + way + "] .end").innerText(), slide = root.locator("input");
	const to = async (day) => { await slide.focus(); await page.keyboard.press("Home"); for (let d = -4; d < day; d++) await page.keyboard.press("ArrowRight"); };
	ok("at rest: the default rail shows the wrong reminder", /1 to a customer who has paid/.test(await end("transfer")) && /^1 reminder, before/.test(await end("card")));
	await to(4); ok("no reminder in the gap: the transfer is clean too", !/who has paid/.test(await end("transfer")) && /2 to a customer/.test(await end("broken")));
	await to(-4); ok("paid early: nothing leaves, except with the link expired", await end("card") === "No reminder at all." && /^3 to a customer/.test(await end("broken")));
	await page.keyboard.press("End"); ok("paid at the end: all three had left", /^3 reminders, all before/.test(await end("card")) && /unpaid/.test(await end("broken")));
	await to(8);
};
