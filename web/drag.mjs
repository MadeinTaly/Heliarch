// While a finger drags a control, the light follows: the last value goes out four times a second, and the next one only when the device has
// answered. The one it stops on is always sent.
export function follower(send, done = () => {}, { every = 250, sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  let id = null, value;
  return {
    holds: (x) => id === x,
    async drag(which, v) {
      if (id !== null && id !== which) return send(which, v);
      value = v; if (id !== null) return;
      id = which; let sent;
      // Let go only after a pause: the control must not jump back under a finger that is still there.
      try { for (;;) { await sleep(every); if (value === sent) break; sent = value; await send(which, sent); } } finally { id = null; done(); }
    }
  };
}
