(() => {
  const jobs = new WeakMap();

  function paperSeed(id) {
    let seed = 2166136261;
    for (const char of id) seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
    return seed >>> 0;
  }

  function drawVisibleText(ctx, element, sheetBounds, scrollBounds, scaleX, scaleY) {
    const node = element.firstChild;
    if (!node || !node.length) return;
    const style = getComputedStyle(element);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.fillStyle = style.color;
    ctx.textBaseline = "middle";
    const range = document.createRange();
    const lines = new Map();
    let offset = 0;
    for (const char of node.data) {
      range.setStart(node, offset);
      offset += char.length;
      range.setEnd(node, offset);
      if (char === "\n") continue;
      const rect = range.getBoundingClientRect();
      if (rect.top >= scrollBounds.bottom) break;
      if (rect.bottom <= scrollBounds.top || rect.height === 0) continue;
      const row = Math.round(rect.top);
      if (!lines.has(row)) lines.set(row, { x: rect.left, y: rect.top + rect.height / 2, text: "" });
      lines.get(row).text += char;
    }
    for (const { x, y, text } of lines.values()) {
      ctx.fillText(text, (x - sheetBounds.left) / scaleX, (y - sheetBounds.top) / scaleY);
    }
  }

  function printPaper(sheet, seed) {
    sheet.classList.add("paper-measure");
    try {
      const width = sheet.clientWidth;
      const height = sheet.clientHeight;
      const density = Math.min(2, 1024 / Math.max(width, height));
      const makeCanvas = () => Object.assign(document.createElement("canvas"), {
        width: Math.round(width * density), height: Math.round(height * density),
      });
      const front = makeCanvas();
      const back = makeCanvas();
      const ink = makeCanvas();
      const ctx = ink.getContext("2d");
      const scroll = sheet.querySelector(".paper-scroll");
      const bounds = sheet.getBoundingClientRect();
      const viewport = scroll.getBoundingClientRect();
      const scaleX = bounds.width / width;
      const scaleY = bounds.height / height;
      ctx.scale(front.width / width, front.height / height);
      ctx.save();
      ctx.beginPath();
      ctx.rect((viewport.left - bounds.left) / scaleX, (viewport.top - bounds.top) / scaleY,
        viewport.width / scaleX, viewport.height / scaleY);
      ctx.clip();
      for (const text of scroll.querySelectorAll("time, p")) {
        drawVisibleText(ctx, text, bounds, viewport, scaleX, scaleY);
      }
      ctx.restore();

      // Wear cuts small irregular flecks from the ink before it is printed on the sheet.
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#0007";
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < width * height * .065; i++) {
        ctx.fillRect(random() * width, random() * height, .28 + random() * .85, .28 + random() * .85);
      }
      for (const canvas of [front, back]) {
        const side = canvas.getContext("2d");
        side.fillStyle = canvas === front ? "#efe4cb" : "#eadebf";
        side.fillRect(0, 0, canvas.width, canvas.height);
        if (canvas === front) side.drawImage(ink, 0, 0);
      }
      const largest = Math.max(width, height);
      return { width: width / largest, height: height / largest, front, back };
    } finally {
      sheet.classList.remove("paper-measure");
    }
  }

  async function waitForProgress(stage, goal, signal) {
    const deadline = performance.now() + 2500;
    // The stage advances only after drawing a frame. Don't remove the sheet on a guessed timer.
    while (Math.abs(stage.state.p - goal) > .001) {
      signal.throwIfAborted();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (performance.now() > deadline) throw new Error("Crumple motion timed out");
    }
  }

  async function playAnimation(element, frames, options, signal) {
    signal.throwIfAborted();
    const animation = element.animate(frames, { fill: "both", ...options });
    const cancel = () => animation.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try { await animation.finished; }
    finally { signal.removeEventListener("abort", cancel); }
    return animation;
  }

  async function toss(element, stageWidth, reduce, signal) {
    const frames = Array.from({ length: 13 }, (_, index) => {
      const progress = index / 12;
      const x = stageWidth * .61 * progress;
      const y = (240 * progress - 145) * progress;
      return { transform: `translate(${x}px, ${y}px) rotate(${270 * progress}deg)`, opacity: Math.min(1, (1 - progress) * 6) };
    });
    if (reduce) await playAnimation(element, [{ opacity: 1 }, { opacity: 0 }], { delay: 180, duration: 180 }, signal);
    else await playAnimation(element, frames, { delay: 240, duration: 590 }, signal);
  }

  async function fallbackDiscard(sheet, layer, reduce, signal) {
    const ball = document.createElement("span");
    ball.className = "paper-ball-fallback";
    ball.hidden = true;
    layer.append(ball);
    const fold = reduce ? [{ opacity: 1 }, { opacity: 0 }] : [
      { opacity: 1, scale: 1 }, { opacity: 1, scale: ".52 .63", rotate: "-15deg", offset: .55 },
      { opacity: 0, scale: ".12", rotate: "18deg" },
    ];
    const animation = await playAnimation(sheet, fold, { duration: reduce ? 170 : 450, easing: "ease-in-out" }, signal);
    sheet.classList.add("paper-in-motion");
    animation.cancel();
    ball.hidden = false;
    await toss(ball, layer.clientWidth, reduce, signal);
  }

  async function run(sheet, ideaId, direction) {
    stop(sheet);
    const controller = new AbortController();
    const { signal } = controller;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (direction === "open" && reduce) return;
    const layer = document.createElement("div");
    layer.className = "paper-motion";
    layer.setAttribute("aria-hidden", "true");
    sheet.after(layer);
    const job = { controller, layer, stage: null };
    jobs.set(sheet, job);

    try {
      const canvas = document.createElement("canvas");
      layer.append(canvas);
      const seed = paperSeed(ideaId);
      if (window.LyricCrumple) {
        job.stage = LyricCrumple.Stage(canvas, {
          drag: false, flashlight: false, fit: Math.min(.93, sheet.clientHeight / canvas.clientHeight),
          paperSurface: printPaper(sheet, seed),
        });
      }
      if (!job.stage) {
        canvas.remove();
        if (direction === "discard") await fallbackDiscard(sheet, layer, reduce, signal);
        return;
      }

      const opening = direction === "open";
      if (opening) sheet.classList.add("paper-in-motion");
      await job.stage.set({ id: ideaId, shape: "ball", type: "memo", seed }, { progress: opening ? 0 : 1 });
      signal.throwIfAborted();
      // Stage schedules its first frame during set(). Present it before replacing the DOM sheet.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      signal.throwIfAborted();
      sheet.classList.add("paper-in-motion");
      canvas.classList.add("paper-motion-visible");
      if (opening) {
        job.stage.uncrumple();
        await waitForProgress(job.stage, 1, signal);
        sheet.classList.remove("paper-in-motion");
        await playAnimation(canvas, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 }, signal);
      } else {
        job.stage.crumple();
        await waitForProgress(job.stage, 0, signal);
        await toss(canvas, layer.clientWidth, reduce, signal);
      }
    } catch {
      if (signal.aborted) return;
      job.stage?.destroy();
      job.stage = null;
      layer.replaceChildren();
      sheet.classList.remove("paper-in-motion");
      if (direction === "discard") await fallbackDiscard(sheet, layer, reduce, signal);
    } finally {
      if (jobs.get(sheet) === job) stop(sheet);
    }
  }

  function stop(sheet) {
    const job = jobs.get(sheet);
    if (!job) return;
    jobs.delete(sheet);
    job.controller.abort();
    job.stage?.destroy();
    job.layer.remove();
    sheet.classList.remove("paper-in-motion");
  }

  window.lyricPaperMotion = { run, stop };
})();
