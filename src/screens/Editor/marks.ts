// What the City Creator draws over the map (CITY-001 to CITY-003): the pick in the accent, a solid ring round a
// picked station and an outline round picked water, with handles on its corners and halfway along its edges while
// they can be dragged; a dashed danger ring round a station standing where the game wouldn't put one, so it reads
// by its shape as well as its colour; the marquee while one is drawn; and a shape on its way, dashed in the danger
// colour where it wouldn't be taken.
import { canExtend } from '@/features/editor/polygon';
import { stationProblems, type Selection, type Tool } from '@/features/editor/state';
import { midpoints, type Sketch } from '@/features/editor/tools/water';
import type { Box } from '@/render/camera';
import { STATION_SIZE } from '@/render/layers/stations';
import type { LayerFactory } from '@/render/renderer';
import type { Vec } from '@/sim/types';
import { css } from '@/render/theme';

/** CSS px: the lines, the gap between a station and its ring, and the dashes. */
const LINE = 2;
const GAP = 5;
const DASH = 4;
const MARQUEE_FILL = 0.08;
/** CSS px: a corner handle's radius, and the smaller one between corners. */
const CORNER = 5;
const MIDPOINT = 3.5;

interface Now {
  selection: Selection;
  tool: Tool;
  marquee: Box | null;
  sketch: Sketch | null;
  /** Where a mouse is over the map, for the edge a shape's next corner would add. */
  hover: Vec | null;
}

function dot(ctx: CanvasRenderingContext2D, p: Vec, r: number) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

export function marks(now: () => Now): LayerFactory {
  return () =>
    (ctx, w, { camera }, theme) => {
      const { selection, tool, marquee, sketch, hover } = now();
      const px = 1 / camera.zoom;
      const accent = css(theme.accent);
      const danger = css(theme.danger);
      const dash = [DASH * px, DASH * px];
      ctx.lineWidth = LINE * px;
      ctx.fillStyle = css(theme['surface-1']);

      if (selection?.kind === 'water') {
        const poly = w.city.water[selection.index];
        if (poly) {
          ctx.beginPath();
          for (const p of poly) ctx.lineTo(p.x, p.y);
          ctx.closePath();
          ctx.strokeStyle = accent;
          ctx.stroke();
          if (tool === 'select' || tool === 'water') {
            ctx.globalAlpha = 0.7;
            for (const m of midpoints(poly)) dot(ctx, m, MIDPOINT * px);
            ctx.globalAlpha = 1;
            for (const c of poly) dot(ctx, c, CORNER * px);
          }
        }
      }

      const problems = stationProblems(
        w.city,
        w.stations.map((s) => s.pos),
      );
      const r = Math.max(STATION_SIZE / 2, 6 * px) + GAP * px;
      w.stations.forEach((s, i) => {
        if (selection?.kind === 'stations' && selection.ids.includes(i)) {
          ctx.beginPath();
          ctx.arc(s.pos.x, s.pos.y, r, 0, Math.PI * 2);
          ctx.strokeStyle = accent;
          ctx.setLineDash([]);
          ctx.stroke();
        }
        if (problems[i]) {
          ctx.beginPath();
          ctx.arc(s.pos.x, s.pos.y, r + (GAP + LINE) * px, 0, Math.PI * 2);
          ctx.strokeStyle = danger;
          ctx.setLineDash(dash);
          ctx.stroke();
        }
      });

      if (sketch) {
        const { pts, closed, ok } = sketch;
        ctx.setLineDash(ok ? [] : dash);
        ctx.strokeStyle = ok ? accent : danger;
        ctx.beginPath();
        for (const p of pts) ctx.lineTo(p.x, p.y);
        if (closed) {
          ctx.closePath();
          ctx.globalAlpha = MARQUEE_FILL * 2;
          ctx.fillStyle = ok ? accent : danger;
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.stroke();
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = accent;
          ctx.stroke();
          const last = pts.at(-1)!;
          // Where the next corner would go, and the edge that would close the shape
          const edge = (to: Vec, good: boolean) => {
            ctx.beginPath();
            ctx.moveTo(last.x, last.y);
            ctx.lineTo(to.x, to.y);
            ctx.setLineDash(dash);
            ctx.strokeStyle = good ? accent : danger;
            ctx.stroke();
          };
          if (hover) edge(hover, canExtend(pts, hover));
          if (pts.length >= 3) edge(pts[0]!, ok);
          ctx.setLineDash([]);
          ctx.strokeStyle = accent;
          pts.forEach((p, i) => dot(ctx, p, (i === 0 && pts.length >= 3 ? CORNER * 1.5 : CORNER) * px));
        }
      }

      if (marquee) {
        const { x0, y0, x1, y1 } = marquee;
        ctx.setLineDash([]);
        ctx.lineWidth = px;
        ctx.strokeStyle = ctx.fillStyle = accent;
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        ctx.globalAlpha = MARQUEE_FILL;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    };
}
