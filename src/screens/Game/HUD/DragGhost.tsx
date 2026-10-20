// What a drag from the dock, or of a train, carries (INPUT-005): the item's chip under the pointer. It moves by
// transform, outside React, so a drag re-renders nothing. It sits below and right of a mouse pointer, and above a
// fingertip, so it never hides the target under the pointer.
import { type Ref, useImperativeHandle, useRef, useState } from 'react';
import type { Ghost } from '@/input/tools/drop';
import type { Resource } from '@/render/symbols';
import { cx } from '@/ui/cx';
import { Symbol } from '@/ui/Symbol';
import { CHIP } from './Islands';

/** CSS px from the pointer to the chip's centre: beside a cursor, above a finger. */
const BESIDE = 24;
const LIFT = 44;

export function DragGhost({ ref }: { ref: Ref<Ghost> }) {
  const el = useRef<HTMLDivElement>(null);
  const [glyph, setGlyph] = useState<Resource | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      show: setGlyph,
      hide: () => setGlyph(null),
      move(x, y, kind) {
        const [dx, dy] = kind === 'touch' ? [0, -LIFT] : [BESIDE, BESIDE];
        if (el.current) el.current.style.transform = `translate(${x + dx}px, ${y + dy}px)`;
      },
    }),
    [],
  );
  return (
    <div
      ref={el}
      aria-hidden
      data-ghost
      hidden={!glyph}
      className={cx(
        CHIP,
        'pointer-events-none fixed top-0 left-0 -translate-1/2 bg-surface-2 text-text-1 shadow-e2',
      )}
    >
      {glyph && <Symbol kind={glyph} size={20} />}
    </div>
  );
}
