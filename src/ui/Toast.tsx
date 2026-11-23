// Toasts (UI-020, design spec §9B): short notices that come in at the top centre, stay --hold-toast (3 s) and fade
// out over its last --dur-fast. Anything can say one with `toast(text)`, or with the `hw:toast` event it sends
// (storage does, persist/idb.ts). At most 3 show at once: a fourth pushes out the oldest. They let every tap and
// click through, and the list is a status region, so a screen reader reads each as it comes. Under reduced motion
// the durations are 1 ms, so they just appear and go.
import { useEffect, useState } from 'react';
import { cssMs, cx } from './cx';

const MAX = 3;

export const toast = (text: string) => dispatchEvent(new CustomEvent('hw:toast', { detail: text }));

export function Toasts({ className }: { className?: string }) {
  const [list, setList] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    let n = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const onToast = (e: Event) => {
      const id = ++n;
      setList((l) => [...l, { id, text: (e as CustomEvent<string>).detail }].slice(-MAX));
      const t = setTimeout(() => {
        timers.delete(t);
        setList((l) => l.filter((x) => x.id !== id));
      }, cssMs('--hold-toast'));
      timers.add(t);
    };
    addEventListener('hw:toast', onToast);
    return () => {
      removeEventListener('hw:toast', onToast);
      timers.forEach(clearTimeout);
    };
  }, []);
  return (
    <div role="status" className={cx('pointer-events-none grid justify-items-center gap-2', className)}>
      {list.map((t) => (
        <p
          key={t.id}
          className="animate-[toast-in_var(--dur-base)_var(--ease-enter)_both,fade-out_var(--dur-fast)_var(--ease-exit)_calc(var(--hold-toast)_-_var(--dur-fast))_forwards] rounded-lg bg-surface-1 px-3 py-2 text-sm text-text-1 shadow-e1"
        >
          {t.text}
        </p>
      ))}
    </div>
  );
}
