const CalloutView = (() => {
  const themes = ["clean", "minimal", "light", "contrast", "custom", "tactical"];
  const effects = ["none", "pulse", "glitch", "trackingIn", "shimmer", "echo", "underline", "fire", "neon"];
  const node = (className, text = "", tag = "div") =>
    Object.assign(document.createElement(tag), { className, textContent: text });

  function background(color, opacity) {
    const match = /^#([0-9a-f]{6})$/i.exec(color || "");
    const rgb = match ? parseInt(match[1], 16) : 0;
    return `rgba(${rgb >> 16}, ${(rgb >> 8) & 255}, ${rgb & 255}, ${opacity ?? 0.85})`;
  }

  function create(stack, { fit: fitOverlay = false } = {}) {
    const surface = stack.closest(".calloutSurface");
    let lastLook = "";
    let lastCards = "";
    let size = 60;
    let rows = [];
    let fittedWidth;
    let fittedHeight;

    function fit() {
      if (!fitOverlay) return;
      fittedWidth = window.innerWidth;
      fittedHeight = window.innerHeight;
      stack.style.removeProperty("--s");
      const height = surface.clientHeight;
      if (!height || stack.getBoundingClientRect().height <= height) return;
      let low = 10;
      let high = size - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        stack.style.setProperty("--s", `${mid}px`);
        if (stack.getBoundingClientRect().height <= height) low = mid;
        else high = mid - 1;
      }
      stack.style.setProperty("--s", `${low}px`);
    }

    function render(look, items, now) {
      const lookKey = JSON.stringify(look);
      const showProgress = look.theme === "tactical" && look.countdownProgress;
      const cardKey = JSON.stringify([look.effect, showProgress,
        items.map(({ kind, text, sub, end, start }) => [kind, text, sub, !!end, end > start])]);
      const lookChanged = lastLook !== lookKey;
      const cardsChanged = lastCards !== cardKey;
      if (lookChanged) {
        lastLook = lookKey;
        size = look.size;
        surface.dataset.theme = themes.includes(look.theme) ? look.theme : "clean";
        surface.dataset.effect = effects.includes(look.effect) ? look.effect : "none";
        surface.style.setProperty("--s", `${size}px`);
        surface.style.setProperty("--fg", look.fg);
        surface.style.setProperty("--safe", look.safe);
        surface.style.setProperty("--bg", background(look.bg, look.bgOpacity));
      }
      if (cardsChanged) {
        lastCards = cardKey;
        rows = items.map((item, index) => {
          const box = node(`box ${item.kind}${index ? " second" : ""}`);
          const big = node("big");
          const head = node("head", item.text, "span");
          head.dataset.text = item.text;
          big.append(head);
          box.append(big);
          const seconds = item.end ? node("secs", "", "span") : null;
          if (seconds) big.append(node("timerSeparator", ": ", "span"), seconds);
          if (item.sub) box.append(node("sub", item.sub));
          const bar = showProgress && item.end > item.start ? node("countdownBar") : null;
          if (bar) {
            bar.setAttribute("aria-hidden", "true");
            box.append(bar);
          }
          return { box, seconds, bar };
        });
        stack.replaceChildren(...rows.map(({ box }) => box));
      }
      rows.forEach(({ seconds, bar }, index) => {
        if (!seconds) return;
        const { start, end } = items[index];
        const remaining = Math.max(0, end - now);
        const secondsLeft = remaining / 1000;
        const text = secondsLeft >= 10 ? `${Math.ceil(secondsLeft)} s` : `${secondsLeft.toFixed(1)} s`;
        if (seconds.textContent !== text) seconds.textContent = text;
        if (bar) bar.style.setProperty("--remaining", Math.min(1, remaining / (end - start)));
      });
      if (fitOverlay && (lookChanged || cardsChanged || fittedWidth !== window.innerWidth || fittedHeight !== window.innerHeight)) fit();
    }
    function preferredHeight() {
      const fittedSize = stack.style.getPropertyValue("--s");
      stack.style.removeProperty("--s");
      const height = stack.offsetHeight + 1;
      if (fittedSize) stack.style.setProperty("--s", fittedSize);
      return height;
    }

    return { fit, render, preferredHeight };
  }
  return { create };
})();
