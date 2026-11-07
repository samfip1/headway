// The settings dialog (UI-016, design spec §9G), opened from the main menu and stacked above the pause dialog.
// Five tabs (the ARIA tablist pattern: arrows, Home and End move and select), each a few rows bound straight to the
// settings store, so every change applies at once and persists. Rows whose feature isn't built yet are left out
// until it is (D-93).
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { UPGRADE_AUTO_PICK_S } from '@/content/balance';
import { resetHints } from '@/persist/hints';
import { get, reset, update, useSettings, type Settings as S } from '@/persist/settings';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { Dialog } from '@/ui/Dialog';
import { Segmented } from '@/ui/Segmented';
import { Slider } from '@/ui/Slider';
import { Switch } from '@/ui/Switch';

const TABS = ['Sound', 'Motion', 'Display', 'Accessibility', 'Gameplay'] as const;
type Tab = (typeof TABS)[number];

// ponytail: a bare blip so a volume change can be heard; SOUND-001's UI press sound on its buses replaces it
let audio: AudioContext | undefined;
function blip(volume: number) {
  if (volume <= 0 || typeof AudioContext === 'undefined') return;
  audio ??= new AudioContext();
  const t = audio.currentTime;
  const gain = new GainNode(audio, { gain: 0 });
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume * 0.3, t + 0.005); // ramps from 0 and back: no clicks
  gain.gain.linearRampToValueAtTime(0, t + 0.06);
  const osc = new OscillatorNode(audio, { frequency: 880 });
  osc.connect(gain).connect(audio.destination);
  osc.onended = () => gain.disconnect();
  osc.start(t);
  osc.stop(t + 0.06);
}
let lastBlip = 0;
/** Sets a volume and plays the blip at what the player will now hear: 80 ms apart at most while dragging. */
function setVolume(key: 'master' | 'music' | 'effects', value: number) {
  update({ [key]: value });
  const s = get();
  const now = performance.now();
  if (s.mute || now - lastBlip < 80) return;
  lastBlip = now;
  blip(s.master * (key === 'music' ? s.music : s.effects));
}

const percent = (v: number) => `${v} %`;
const volume = (s: S, key: 'master' | 'music' | 'effects', label: string) => (
  <Slider
    label={label}
    value={Math.round(s[key] * 100)}
    format={percent}
    onChange={(v) => setVolume(key, v / 100)}
  />
);
type Flag =
  | 'mute'
  | 'autoFit'
  | 'nudge'
  | 'largeUi'
  | 'linePatterns'
  | 'cvdPalette'
  | 'announce'
  | 'autoPause'
  | 'autoPickUpgrade';
const toggle = (s: S, key: Flag, label: string, hint?: string) => (
  <Switch label={label} hint={hint} checked={s[key]} onChange={(v) => update({ [key]: v })} />
);

function rows(tab: Tab, s: S): ReactNode {
  switch (tab) {
    case 'Sound':
      return (
        <>
          {volume(s, 'master', 'Master')}
          {volume(s, 'music', 'Music')}
          {volume(s, 'effects', 'Effects')}
          {toggle(s, 'mute', 'Mute')}
        </>
      );
    case 'Motion':
      return (
        <>
          <Segmented
            label="Reduce motion"
            options={[
              { value: 'system', label: 'System' },
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
            value={s.reduceMotion}
            onChange={(v) => update({ reduceMotion: v })}
          />
          {toggle(s, 'autoFit', 'Camera auto-fit', 'Zooms out as the city grows.')}
          {toggle(s, 'nudge', 'Camera nudge', 'Pans to a station about to overcrowd.')}
        </>
      );
    case 'Display':
      return (
        <>
          <Segmented
            label="Theme"
            options={[
              { value: 'dusk', label: 'Dusk' },
              { value: 'daylight', label: 'Daylight' },
              { value: 'contrast', label: 'High contrast' },
            ]}
            value={s.theme}
            onChange={(v) => update({ theme: v })}
          />
          <Segmented
            label="Render quality"
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'high', label: 'High' },
              { value: 'battery', label: 'Battery' },
            ]}
            value={s.quality}
            onChange={(v) => update({ quality: v })}
          />
        </>
      );
    case 'Accessibility':
      return (
        <>
          {toggle(s, 'largeUi', 'Larger UI', 'Text and controls at 115 %.')}
          {toggle(s, 'linePatterns', 'Line patterns', 'Dashes, dots and rails tell the lines apart.')}
          {toggle(
            s,
            'cvdPalette',
            'Colour-blind mode',
            'Every line shows its pattern, and its number at any zoom.',
          )}
          {toggle(
            s,
            'announce',
            'Screen-reader announcements',
            'Crowding, week ends, upgrades and game over, read out as they happen.',
          )}
        </>
      );
    case 'Gameplay':
      return (
        <>
          <Segmented
            label="Starting speed"
            options={[
              { value: '1', label: '1×' },
              { value: '2', label: '2×' },
              { value: '4', label: '4×' },
            ]}
            value={String(s.speed) as '1' | '2' | '4'}
            onChange={(v) => update({ speed: Number(v) as S['speed'] })}
          />
          {toggle(s, 'autoPause', 'Pause when you switch away')}
          {toggle(
            s,
            'autoPickUpgrade',
            `Choose the weekly upgrade after ${UPGRADE_AUTO_PICK_S} s`,
            "Takes card 1 if you haven't chosen.",
          )}
          <ResetHints />
        </>
      );
  }
}

/** Hints aren't a setting, so Reset to defaults leaves them alone; this brings them all back (PULSE-005). */
function ResetHints() {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span role="status" className="text-text-2">
        {done ? 'Hints will show again.' : 'Hints show once each.'}
      </span>
      <Button
        size="sm"
        onClick={() => {
          resetHints();
          setDone(true);
        }}
      >
        Reset hints
      </Button>
    </div>
  );
}

export function Settings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSettings((x) => x);
  const [tab, setTab] = useState<Tab>('Sound');
  const [confirm, setConfirm] = useState(false);
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  // Focus starts on the selected tab. Chromium would focus the tab strip itself, as it can scroll.
  useEffect(() => {
    if (open) tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(tab);
    const n = TABS.length;
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setTab(TABS[next % n]!);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next % n]!.focus();
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title="Settings"
        footer={
          <>
            <Button className="mr-auto" onClick={() => setConfirm(true)}>
              Reset to defaults
            </Button>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </>
        }
      >
        <div
          ref={tabs}
          role="tablist"
          aria-label="Settings"
          onKeyDown={onKey}
          className="-mx-1 flex overflow-x-auto border-b border-hairline px-1"
        >
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`${id}-${t}`}
              aria-selected={t === tab}
              aria-controls={`${id}-panel`}
              tabIndex={t === tab ? 0 : -1}
              onClick={() => setTab(t)}
              className={cx(
                // Phones share the width out, so all five fit from 360 px wide; narrower, the strip scrolls
                '-mb-px h-10 flex-1 shrink-0 cursor-pointer border-b-2 px-1 text-sm whitespace-nowrap pointer-coarse:h-11 md:flex-none md:px-3',
                '-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent-strong',
                t === tab
                  ? 'border-accent font-semibold text-text-1'
                  : 'border-transparent text-text-2 hover:text-text-1',
              )}
            >
              {t}
            </button>
          ))}
        </div>
        {/* A fixed floor, so the dialog doesn't jump in size from tab to tab */}
        <div
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-${tab}`}
          className="grid min-h-64 content-start gap-5 pt-5"
        >
          {rows(tab, s)}
        </div>
      </Dialog>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        size="sm"
        title="Reset all settings?"
        description="Sound, motion, display, accessibility and gameplay go back to how they were at first."
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                reset();
                setConfirm(false);
              }}
            >
              Reset
            </Button>
          </>
        }
      />
    </>
  );
}
