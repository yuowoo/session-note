/**
 * Shrinks an element's font size until its text fits on one line, never going
 * below `min` px. Refits when the element resizes, the text changes or web fonts load.
 * The element should have `white-space: nowrap`. Its parent's width is the space to fill,
 * so the element may sit in a flex row and still grow back when the row widens.
 */
export function fitText(node: HTMLElement, opts: { text?: string; min?: number } = {}) {
  let min = opts.min ?? 16;
  const fit = () => {
    node.style.fontSize = "";
    const max = parseFloat(getComputedStyle(node).fontSize);
    const width = node.clientWidth;
    if (!width || node.scrollWidth <= width) return;
    // Width scales with font size, so one ratio gets close; trim a little more until it fits.
    let size = Math.max(min, Math.floor((max * width) / node.scrollWidth));
    node.style.fontSize = size + "px";
    while (size > min && node.scrollWidth > node.clientWidth) node.style.fontSize = --size + "px";
  };
  // Fitting changes the height (and in a flex row the element's own width), so watch only the parent's width.
  let lastWidth = -1;
  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === lastWidth) return;
    lastWidth = entry.contentRect.width;
    fit();
  });
  observer.observe(node.parentElement ?? node);
  // Glyph slices of web fonts arrive lazily, each one can change the width.
  document.fonts?.ready.then(fit);
  document.fonts?.addEventListener("loadingdone", fit);
  fit();
  return {
    update(next: { text?: string; min?: number } = {}) {
      min = next.min ?? 16;
      fit();
    },
    destroy() {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    },
  };
}
