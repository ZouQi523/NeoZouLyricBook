(() => {
  const surfaces = new WeakMap();
  const svgNamespace = "http://www.w3.org/2000/svg";
  let nextFilterId = 0;

  const resize = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const surface = surfaces.get(target);
      if (surface && target.clientWidth && target.clientHeight) drawSurface(target, surface);
    }
  });

  function randomFor(id) {
    let seed = 2166136261;
    for (const char of id) seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function makeFold(random, x, y, angle, primary) {
    return {
      x, y, cos: Math.cos(angle), sin: Math.sin(angle),
      length: primary ? .48 + random() * .24 : .16 + random() * .31,
      width: primary ? .018 + random() * .019 : .011 + random() * .019,
      rise: (primary ? .014 + random() * .012 : .005 + random() * .013) * (random() < .27 ? -1 : 1),
      bend: (random() - .5) * .31,
      kink: (random() - .5) * .24,
    };
  }

  function makeProfile(id) {
    const random = randomFor(id);
    const angle = .27 + random() * 1.02;
    const folds = [
      makeFold(random, .43, .29 + random() * .18, angle, true),
      makeFold(random, .57, .57 + random() * .14, angle + 1.4 + random() * .55, true),
    ];
    for (let i = 0; i < 11; i++) {
      folds.push(makeFold(random, random(), random(), random() * Math.PI, false));
    }

    // Sample the outline clockwise, with one slightly lifted and bent corner.
    const top = Array.from({ length: 11 }, (_, i) => [3 + i * 9.2, i === 10 ? 3.9 : 1 + random() * 1.3]);
    const right = Array.from({ length: 9 }, (_, i) => [97.3 + random() * 1.8, 8 + i * 10.7]);
    const bottom = Array.from({ length: 11 }, (_, i) => [96 - i * 9.2, 97.3 + random() * 1.6]);
    const left = Array.from({ length: 9 }, (_, i) => [.8 + random() * 2.1, 94 - i * 10.6]);
    const edge = [...top, ...right, ...bottom, ...left]
      .map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(", ");
    return { folds, edge, tilt: (random() - .5) * 2.8, tint: random(), phase: random() * Math.PI * 2 };
  }

  function elevation(x, y, { folds, phase }) {
    let height = .018 * Math.sin(5 * x + 4 * y + phase) + .011 * Math.sin(7 * y - 9 * x + phase);
    const corner = Math.max(0, (x - y - .72) / .28);
    height += .072 * corner * corner;
    for (const fold of folds) {
      const dx = x - fold.x;
      const dy = y - fold.y;
      const along = dx * fold.cos + dy * fold.sin;
      const extent = along / fold.length;
      if (Math.abs(extent) >= 1) continue;
      const across = dy * fold.cos - dx * fold.sin - along * (fold.bend * extent + fold.kink * Math.abs(extent));
      const distance = across / (fold.width * (.8 + .4 * Math.abs(extent)));
      if (Math.abs(distance) > 4) continue;
      const taper = 1 - extent * extent;
      const trough = distance + .92;
      height += taper * taper * fold.rise * (Math.exp(-distance * distance) - .39 * Math.exp(-trough * trough * 1.9));
    }
    return height;
  }

  function svgNode(name, attributes = {}) {
    const node = document.createElementNS(svgNamespace, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  function makeInkFilter() {
    const id = "paper-ink-" + ++nextFilterId;
    const svg = svgNode("svg", { class: "paper-defs", "aria-hidden": "true" });
    const filter = svgNode("filter", {
      id, x: 0, y: 0, filterUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB",
    });
    const map = svgNode("feImage", { x: 0, y: 0, preserveAspectRatio: "none", result: "surface" });
    filter.append(map, svgNode("feDisplacementMap", {
      in: "SourceGraphic", in2: "surface", scale: 9, xChannelSelector: "R", yChannelSelector: "G", result: "impression",
    }), svgNode("feColorMatrix", {
      in: "surface", type: "matrix", values: "0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0", result: "inkCoverage",
    }), svgNode("feComposite", { in: "impression", in2: "inkCoverage", operator: "in" }));
    const defs = svgNode("defs");
    defs.append(filter);
    svg.append(defs);
    return { id, svg, filter, map };
  }

  function drawSurface(element, surface) {
    const { canvas, mapCanvas, profile, ink, filter, map, id } = surface;
    const cssWidth = element.clientWidth;
    const cssHeight = element.clientHeight;
    const density = Math.min(window.devicePixelRatio || 1, 1.6, 720 / Math.max(cssWidth, cssHeight));
    const width = Math.max(2, Math.round(cssWidth * density));
    const height = Math.max(2, Math.round(cssHeight * density));
    const renderKey = `${cssWidth}:${cssHeight}:${width}:${height}`;
    if (surface.renderKey === renderKey) return;
    surface.renderKey = renderKey;
    canvas.width = mapCanvas.width = width;
    canvas.height = mapCanvas.height = height;
    const ctx = canvas.getContext("2d");
    const mapCtx = mapCanvas.getContext("2d");
    const paper = ctx.createImageData(width, height);
    const inkMap = mapCtx.createImageData(width, height);
    const heights = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        heights[y * width + x] = elevation(x / (width - 1), y / (height - 1), profile);
      }
    }

    const random = randomFor(String(profile.phase));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        const dx = (heights[y * width + Math.min(x + 1, width - 1)] - heights[y * width + Math.max(0, x - 1)]) * width * .5;
        const dy = (heights[Math.min(y + 1, height - 1) * width + x] - heights[Math.max(0, y - 1) * width + x]) * height * .5;
        // Light the paper from the upper left and project the ink onto the same relief.
        const light = (.71 + dx * .54 + dy * .44) / Math.hypot(dx, dy, 1);
        const grain = random();
        const fiber = Math.sin(x * .31 + y * 1.23 + profile.phase) * 1.4 + (grain - .5) * 10;
        const shade = (light - .71) * 89 + fiber + heights[index] * 56;
        const tint = profile.tint * 5;
        const pixel = index * 4;
        paper.data[pixel] = 239 + shade + tint;
        paper.data[pixel + 1] = 229 + shade;
        paper.data[pixel + 2] = 207 + shade - tint;
        paper.data[pixel + 3] = 255;
        inkMap.data[pixel] = 128 + heights[index] * 830 + dx * 20;
        inkMap.data[pixel + 1] = 128 - heights[index] * 1320 + dy * 22;
        const abrasion = Math.min(.24, Math.max(0, light - .72) * 1.1);
        const skip = grain > .91 - abrasion * .42;
        inkMap.data[pixel + 2] = (skip ? 112 + random() * 112 : 239 + random() * 16) - abrasion * 150;
        inkMap.data[pixel + 3] = 255;
      }
    }
    ctx.putImageData(paper, 0, 0);
    mapCtx.putImageData(inkMap, 0, 0);
    for (const node of [filter, map]) {
      node.setAttribute("width", cssWidth);
      node.setAttribute("height", cssHeight);
    }
    map.setAttribute("href", mapCanvas.toDataURL());
    ink.style.filter = `url(#${id})`;
  }

  function mount(element, ink, ideaId) {
    let surface = surfaces.get(element);
    if (!surface) {
      const canvas = document.createElement("canvas");
      canvas.className = "paper-surface";
      canvas.setAttribute("aria-hidden", "true");
      surface = { canvas, ink, mapCanvas: document.createElement("canvas"), ...makeInkFilter() };
      surfaces.set(element, surface);
      element.prepend(canvas, surface.svg);
      resize.observe(element);
    }
    if (surface.ideaId === ideaId) return;
    surface.ideaId = ideaId;
    surface.profile = makeProfile(ideaId);
    surface.renderKey = null;
    element.style.setProperty("--edge", `polygon(${surface.profile.edge})`);
    element.style.setProperty("--tilt", `${surface.profile.tilt.toFixed(2)}deg`);
    if (element.clientWidth && element.clientHeight) drawSurface(element, surface);
  }

  window.lyricPaper = { mount, unmount: (element) => resize.unobserve(element) };
})();
