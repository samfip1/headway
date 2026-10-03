import type { SVGProps } from 'react';
import { BOX, GLYPH_PATHS, type Glyph } from '@/render/symbols';

type Props = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  kind: Glyph;
  size?: number;
  /** Names the glyph for assistive tech; without it the glyph is decorative and hidden. */
  label?: string;
};

/**
 * A game-object glyph as crisp SVG: the same path the canvas draws. Filled with currentColor; pass `fill`,
 * `stroke` and `strokeWidth` to draw it station-style.
 */
export function Symbol({ kind, size = 20, label, ...rest }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${BOX} ${BOX}`}
      fill="currentColor"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      {...rest}
    >
      <path d={GLYPH_PATHS[kind]} fillRule="evenodd" />
    </svg>
  );
}
