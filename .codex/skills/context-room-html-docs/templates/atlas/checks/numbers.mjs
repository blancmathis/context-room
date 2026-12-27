// EXAMPLE: delete with src/regions/numbers.js. Each control, each case, its end.
// Runs in the page and in a sandboxed frame. root is the region; ok(name, boolean) notes a result.
export default async ({ root, ok }) => {
	const press = (name, i = 0) => root.getByRole("button", { name, exact: true }).nth(i).click();
	const says = () => root.locator(".foot p").innerText(), rows = () => root.locator(".book li:not(.free)").count(), next = () => root.locator(".free .no").innerText();
	ok("at rest: 4 lines, next is F-045", await rows() === 4 && await next() === "F-045");
	await press("Send"); ok("send: takes F-045", await rows() === 5 && await next() === "F-046" && /F-045/.test(await says()));
	await press("Delete"); ok("delete a draft: no hole", await rows() === 5 && await next() === "F-046" && /no hole/.test(await says()) && await root.locator(".draft").count() === 0);
	await press("Send again"); ok("refused email: same number", await rows() === 5 && /F-043/.test(await says()) && await root.locator("small.bad").count() === 0);
	await press("Cancel"); ok("cancel: the line stays, a credit note comes", await rows() === 6 && await root.locator(".off").count() === 2 && await root.locator(".book path").count() === 2);
	ok("the total follows", /220/.test(await root.locator(".total").innerText()));
	await press("Start again"); ok("start again", await rows() === 4 && await root.locator(".draft").count() === 2);
};
