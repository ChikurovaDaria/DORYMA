(() => {
  const opening = document.getElementById("opening");
  if (!opening) return;
  // The short branded opening always plays; 3D motion preferences remain independent.
  const canvas = opening.querySelector("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) { opening.remove(); return; }

  // Start the reveal when the image is ready, not while it is downloading.
  let started;
  const mask = new Image();
  const palette = ["#6e201e", "#ae2d29", "#da3b32", "#ff4e3e", "#ff6d54",
    "#65463a", "#a5775e", "#d4a98b", "#f0cbb0", "#ffe4cd"];
  const glyphs = ".:+=#&@";
  const ease = (start, end, value) => {
    const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
    return t * t * (3 - 2 * t);
  };
  const backdrop = document.createElement("canvas");
  const background = backdrop.getContext("2d");
  let grid;
  let frame;
  let leaving;
  const events = new AbortController();
  const options = { signal: events.signal };
  let deadline;

  function dismiss() {
    clearTimeout(deadline);
    cancelAnimationFrame(frame);
    events.abort();
    if (grid) document.documentElement.dataset.openingPlayed = "";
    opening.remove();
  }

  function alignFragment() {
    if (!location.hash) return;
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
  }

  function leave() {
    if (!opening.isConnected || leaving !== undefined) return;
    leaving = performance.now();
    alignFragment();
    opening.classList.add("is-leaving");
    setTimeout(dismiss, 220);
  }

  function prepareGrid() {
    const { width, height } = opening.getBoundingClientRect();
    if (!width || !height) return;
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.65);
    const artWidth = Math.min(width * .86, height * .60, 560);
    const artHeight = artWidth * mask.height / mask.width;
    const columns = width < 600 ? 52 : 76;
    const stepX = artWidth / columns;
    const font = stepX * 1.65;
    const rows = Math.round(artHeight / (font * 1.05));
    const stepY = artHeight / rows;
    canvas.width = backdrop.width = Math.round(width * pixelRatio);
    canvas.height = backdrop.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.font = `bold ${font}px Consolas, monospace`;
    context.textAlign = "center";
    context.textBaseline = "middle";

    background.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    background.fillStyle = "#100e0e";
    background.fillRect(0, 0, width, height);
    background.font = "11px Consolas, monospace";
    for (let y = 9; y < height; y += 14) {
      for (let x = 9; x < width; x += 11) {
        const edge = Math.max(Math.abs(x / width - .5), Math.abs(y / height - .5));
        const seed = (x * 19 + y * 31 + x * y) % 17;
        background.fillStyle = `rgba(145,137,137,${(.065 + seed * .006) * ease(.57, .15, edge)})`;
        background.fillText(".:+'" [seed % 4], x, y);
      }
    }

    const sample = document.createElement("canvas");
    sample.width = columns;
    sample.height = rows;
    const sampler = sample.getContext("2d");
    sampler.drawImage(mask, 0, 0, columns, rows);
    const { data } = sampler.getImageData(0, 0, columns, rows);
    const cells = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const i = (y * columns + x) * 4;
        const alpha = data[i + 3] / 255;
        if (alpha < .16) continue;
        const paper = data[i + 1] > 102;
        const texture = ((x * 53 + y * 31 + x * y * 7) % 19) / 18;
        const density = Math.min(6, Math.floor(alpha * (paper ? 4.5 : 6.7) + texture * 1.6));
        cells.push({ x: (x + .5 - columns / 2) * stepX, y: (y + .5 - rows / 2) * stepY,
          across: x / columns, alpha, paper, texture, density });
      }
    }
    grid = { width, height, cells };
  }

  function draw(now) {
    if (!opening.isConnected) { dismiss(); return; }
    if (!grid) return;
    if (started === undefined) started = now;
    const elapsed = now - started;
    const age = elapsed;
    if (leaving === undefined && ((elapsed >= 1100 && "interfaceReady" in document.documentElement.dataset) || elapsed >= 1450)) {
      leave();
      if (!opening.isConnected) return;
    }
    if (grid) {
      const { width, height, cells } = grid;
      const exit = leaving === undefined ? 0 : ease(leaving, leaving + 210, now);
      const sweep = (age - 160) / 610;
      context.drawImage(backdrop, 0, 0, width, height);
      context.save();
      context.translate(width / 2, height * .48);
      context.scale(1 + .055 * exit, 1 + .055 * exit);
      for (const cell of cells) {
        const light = sweep - cell.across * .67;
        const base = ease(25, 300, age) * (cell.paper ? .18 : .38);
        const reveal = ease(-.18, .16, light - (cell.paper ? .09 : 0));
        const brightness = base + (1 - base) * reveal;
        const shine = Math.max(0, 1 - Math.abs(light - .15) * 7);
        context.globalAlpha = cell.alpha * brightness * (1 - exit * .28);
        const tone = Math.min(4, Math.floor(brightness * 2.8 + shine * .9 + cell.texture * 1.25));
        context.fillStyle = palette[(cell.paper ? 5 : 0) + tone];
        context.fillText(glyphs[reveal < .4 ? Math.max(0, cell.density - 2) : cell.density], cell.x, cell.y);
      }
      context.restore();
    }
    frame = requestAnimationFrame(draw);
  }

  addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); leave(); }
  }, options);
  addEventListener("resize", () => { if (grid) prepareGrid(); }, options);
  addEventListener("pagehide", dismiss, options);
  mask.onload = () => {
    if (!opening.isConnected) return;
    try {
      prepareGrid();
      if (!grid || !grid.cells.length) { dismiss(); return; }
      frame = requestAnimationFrame(draw);
    } catch { dismiss(); }
  };
  mask.onerror = dismiss;
  opening.hidden = false;
  // A failed or slow asset must never trap the visitor on the opening layer.
  deadline = setTimeout(() => { alignFragment(); dismiss(); }, 2500);
  mask.src = new URL("./assets/daruma-intro.webp", document.currentScript.src);
})();
