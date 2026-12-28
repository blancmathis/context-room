// The Hub list follows what happens in its projects (T-c1 F2): a write asks for a rebuild, one rebuild at a time.
// A stream of writes by agents rebuilds a third of the time at most. A decision by a person does not wait that long:
// the page it leads to would list, for up to twice the time of a rebuild, a file that is already decided.
const SETTLE_MS = 300;
const DECISION_WAIT_MS = 2_000;
// Nobody asked the Hub anything for a minute: a rebuild waits until the agents stop writing for 5 s, and comes every
// 30 s at most. The next request brings it forward.
const AWAY_AFTER_MS = 60_000;
const AWAY_SETTLE_MS = 5_000;
const AWAY_EVERY_MS = 30_000;

export function createHubFollow(rebuild) {
  let timer = null, dueAt = 0, running = false, again = "", closed = false, endedAt = 0, tookMs = 0, lookedAt = 0, firstAt = 0, slow = false;
  const run = async () => {
    timer = null;
    running = true;
    firstAt = 0;
    again = "";
    const startedAt = Date.now();
    try { await rebuild(); } catch {}
    running = false;
    endedAt = Date.now();
    tookMs = endedAt - startedAt;
    if (again) follow({ decision: again === "decision" });
  };
  const follow = ({ decision = false } = {}) => {
    // A closed server rebuilds nothing: a late rebuild would write the Hub home again after its owner removed it.
    if (closed) return;
    if (running) {
      if (decision || !again) again = decision ? "decision" : "write";
      return;
    }
    const now = Date.now();
    const away = !decision && now - lookedAt > AWAY_AFTER_MS;
    firstAt ||= now;
    const rest = Math.max(SETTLE_MS, endedAt + 2 * tookMs - now);
    const wait = decision ? Math.min(rest, DECISION_WAIT_MS)
      : away ? Math.max(rest, Math.min(Math.max(AWAY_SETTLE_MS, endedAt + AWAY_EVERY_MS - now), Math.max(firstAt, endedAt) + AWAY_EVERY_MS - now)) : rest;
    if (timer) {
      if (!(slow && away) && now + wait >= dueAt) return;
      clearTimeout(timer);
    }
    slow = away;
    dueAt = now + wait;
    timer = setTimeout(run, wait);
    timer.unref?.();
  };
  return {
    follow,
    /** Somebody asks the Hub: what waits because nobody looked waits no more. */
    look() {
      lookedAt = Date.now();
      if (timer && slow) follow();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      timer = null;
    },
  };
}
