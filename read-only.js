// Trusted host boundary. Only the numbered observation and pixels go to the
// operator. Neither the region map nor the raw input adapter is an MCP tool.
function requireSafe(condition) {
  if (!condition) throw Error("Read-only input denied");
}

function regions(list = [], width, height) {
  requireSafe(Array.isArray(list));
  return list.map((box) => {
    requireSafe(Array.isArray(box) && box.length === 4);
    const [l, t, r, b] = box;
    requireSafe([l, t, r, b].every(Number.isSafeInteger) &&
      0 <= l && l < r && r <= width && 0 <= t && t < b && b <= height);
    return [l, t, r, b];
  });
}

function inside(boxes, x, y) {
  return Number.isSafeInteger(x) && Number.isSafeInteger(y) &&
    boxes.some(([l, t, r, b]) => l <= x && x < r && t <= y && y < b);
}

export function createReadOnlyController({
  app, guide, maxInputs, maxSeconds, observe, send, signal,
}) {
  requireSafe(typeof app === "string" && app.length > 0);
  requireSafe(guide === undefined ||
    (typeof guide === "string" && guide.length > 0 && guide !== app));
  requireSafe(Number.isInteger(maxInputs) && maxInputs > 0 && maxInputs <= 200);
  requireSafe(Number.isInteger(maxSeconds) && maxSeconds > 0 && maxSeconds <= 3600);
  requireSafe(typeof observe === "function" && typeof send === "function");
  const until = performance.now() + maxSeconds * 1000;
  let active = app;
  let closed = false;
  let busy = false;
  let count = 0;
  let sequence = 0;
  let pending;
  function check() {
    requireSafe(!closed && !signal?.aborted && count < maxInputs && performance.now() < until);
  }
  function close() {
    closed = true;
    pending = undefined;
  }
  function arm(frame, permissions) {
    pending = undefined;
    check();
    const { target, width, height, digest } = frame;
    requireSafe(!busy && target === active && typeof digest === "string" &&
      /^[a-f0-9]{64}$/.test(digest) &&
      [width, height].every((n) => Number.isSafeInteger(n) && n > 0));
    pending = {
      sequence: ++sequence, width, height, digest,
      clicks: regions(permissions.clicks, width, height),
      scrolls: regions(permissions.scrolls, width, height),
      paging: active === guide && permissions.paging === true,
    };
    return sequence;
  }
  async function perform(ticket, request) {
    check();
    requireSafe(!busy && pending && pending.sequence === ticket);
    const permit = pending;
    pending = undefined;
    requireSafe(Array.isArray(request));
    const action = [...request];
    const [kind, x, y, delta] = action;
    let destination = active;
    if (kind === "click") {
      requireSafe(action.length === 3 && inside(permit.clicks, x, y));
    } else if (kind === "scroll") {
      requireSafe(action.length === 4 && inside(permit.scrolls, x, y) &&
        Number.isInteger(delta) && delta !== 0 && Math.abs(delta) <= 2400);
    } else if (kind === "key") {
      requireSafe(action.length === 2 && permit.paging &&
        ["Page_Down", "Page_Up", "Home", "End"].includes(x));
    } else if (kind === "switch") {
      requireSafe(action.length === 2 && guide &&
        x === (active === app ? "guide" : "app"));
      destination = active === app ? guide : app;
    } else throw Error("Read-only input denied");
    busy = true;
    try {
      const fresh = await observe(active);
      check();
      requireSafe(fresh.target === active && fresh.digest === permit.digest &&
        fresh.width === permit.width && fresh.height === permit.height &&
        fresh.handle != null);
      count++;
      try {
        await send(fresh.handle, action, destination);
        active = destination;
      } catch (error) {
        // Input might have landed. Never retry a delivery with unknown outcome.
        close();
        throw error;
      }
    } finally {
      busy = false;
    }
  }
  return Object.freeze({ arm, perform, close });
}
