// Device-pixel sizing for the game canvas (CANVAS-001).

export interface Size {
  w: number;
  h: number;
}

/**
 * The canvas backing store for a CSS box. Uses the browser's exact device-pixel box when it has one, the DPR is
 * under the cap, and the box agrees with CSS × dpr to within a pixel (it doesn't under DevTools DPR emulation);
 * otherwise CSS size × min(dpr, cap), rounded. `scale` is backing pixels per CSS pixel, for the renderer.
 */
export function backingSize(css: Size, dpr: number, cap: number, device?: Size): Size & { scale: number } {
  const s = Math.min(dpr, cap);
  const exact =
    device && dpr <= cap && Math.abs(device.w - css.w * dpr) <= 1 && Math.abs(device.h - css.h * dpr) <= 1;
  const { w, h } = exact ? device : { w: Math.round(css.w * s), h: Math.round(css.h * s) };
  const bw = Math.max(1, w);
  const bh = Math.max(1, h);
  return { w: bw, h: bh, scale: css.w > 0 ? bw / css.w : s };
}

/**
 * Calls `onChange` whenever the device pixel ratio changes (a window dragged to another screen, browser zoom).
 * A resolution media query only matches one value, so it is re-armed after every change. Returns a stop function.
 */
export function watchDpr(onChange: () => void): () => void {
  let mq: MediaQueryList;
  const fire = () => {
    arm();
    onChange();
  };
  const arm = () => {
    mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    mq.addEventListener('change', fire, { once: true });
  };
  arm();
  return () => mq.removeEventListener('change', fire);
}
