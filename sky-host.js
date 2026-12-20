// Optional binding for an existing sky session. Run inside the customer's
// computer-use host only. No new browser, automation service or credentials.
export function skyHost(sky, window) {
  const id = window.id;
  return {
    async observe() {
      await sky.activate_window({ window });
      await new Promise((r) => setTimeout(r, 250));
      let state;
      try {
        state = await sky.get_window_state({
          window,
          include_text: false,
          include_screenshot: true,
        });
      } catch (cause) {
        if (!/could not capture accessibility state for browser window/i.test(cause.message))
          throw cause;
        throw Object.assign(Error("Window observation unavailable", { cause }), {
          code: "ACE_OBSERVATION_UNAVAILABLE",
        });
      }
      if (state.window.id !== id || state.window.app !== window.app)
        throw Error("Wrong window");
      window = state.window;
      const { width, height, url, id: handle } = state.screenshots[0];
      if (!url.startsWith("data:image/jpeg;base64,"))
        throw Error("Need JPEG pixels");
      return {
        hwnd: id,
        width,
        height,
        handle,
        jpeg: Buffer.from(url.split(",")[1], "base64"),
      };
    },
    async send(screenshotId, [kind, x, y, delta]) {
      const args = { window, screenshotId, x, y };
      if (kind === "scroll")
        await sky.scroll({ ...args, scrollX: 0, scrollY: delta });
      else if (kind === "click") await sky.click(args);
      else throw Error("Unsupported action");
      await new Promise((r) => setTimeout(r, 1250));
    },
  };
}
