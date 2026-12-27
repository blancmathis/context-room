// No test makes a sound: headless WebKit is not silent. tools.mjs opens every browser through here.
const hush = () => {
	if (window.__muted) return; window.__muted = true;
	if (window.AudioNode) {
		const connect = AudioNode.prototype.connect, gains = new WeakMap();
		AudioNode.prototype.connect = function (to, ...rest) {
			if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...rest);
			let g = gains.get(to); if (!g) { g = to.context.createGain(); g.gain.value = 0; connect.call(g, to); gains.set(to, g); }
			connect.call(this, g, ...rest); return to;
		};
	}
	const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { this.muted = true; return play.call(this); };
	addEventListener("play", (e) => { e.target.muted = true; }, true); // autoplay
	if (window.speechSynthesis) window.speechSynthesis.speak = () => {};
};
export const mute = (type) => ({ launch: async (options) => {
	const browser = await type.launch(options);
	for (const m of ["newContext", "newPage"]) { const make = browser[m].bind(browser); browser[m] = async (...a) => { const x = await make(...a); await x.addInitScript(hush); return x; }; }
	return browser;
} });
