// The game's drawing surface (CANVAS-001). Owns only the <canvas>: it fills its parent, keeps the backing store
// matched to device pixels, and tells the engine when it is ready and when its size changes. In a game it is also
// focusable, for building with the keyboard (A11Y-003).
import { useEffect, useRef } from 'react';
import { backingSize, watchDpr, type Size } from '@/render/dpr';

interface Props {
  onReady?: (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => void;
  /** CSS size, and backing pixels per CSS pixel (the device pixel ratio, after the cap). */
  onResize?: (cssW: number, cssH: number, dpr: number) => void;
  /** Highest backing-store scale; lower it to save fill rate. Default 2. */
  qualityCap?: number;
  label?: string;
  /** Makes the map a keyboard surface (A11Y-003): focusable, with the keys it takes described by this element. */
  keysHint?: string;
}

export function GameCanvas({ onReady, onResize, qualityCap = 2, label = 'Metro map', keysHint }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const callbacks = useRef({ onReady, onResize });
  useEffect(() => {
    callbacks.current = { onReady, onResize };
  });

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    callbacks.current.onReady?.(canvas, ctx);
    let css: Size = { w: canvas.clientWidth, h: canvas.clientHeight };
    let device: Size | undefined;
    const apply = () => {
      const { w, h, scale } = backingSize(css, devicePixelRatio, qualityCap, device);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w; // resizing clears the canvas, so only when it changes
        canvas.height = h;
      }
      callbacks.current.onResize?.(css.w, css.h, scale);
    };
    // Once now, from the laid-out size: the observer's first report comes after the first frame, and a camera that
    // thinks the view is 1×1 fits the opening stations to the minimum zoom.
    apply();
    const ro = new ResizeObserver(([e]) => {
      css = { w: e!.contentRect.width, h: e!.contentRect.height };
      const d = e!.devicePixelContentBoxSize?.[0];
      device = d ? { w: d.inlineSize, h: d.blockSize } : undefined;
      apply();
    });
    try {
      ro.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      ro.observe(canvas); // Safari: no device-pixel box, so CSS size × dpr
    }
    const stopDpr = watchDpr(() => {
      device = undefined; // stale until the observer reports the new box
      apply();
    });
    return () => {
      ro.disconnect();
      stopDpr();
    };
  }, [qualityCap]);

  return (
    <canvas
      ref={ref}
      // An application, so a screen reader passes the map's keys through rather than reading by them
      role={keysHint ? 'application' : 'img'}
      aria-label={label}
      {...(keysHint && { tabIndex: 0, 'aria-describedby': keysHint })}
      className="block size-full touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-strong"
    />
  );
}
