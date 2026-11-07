// The pause dialog (UI-014, design spec §9E). Esc or the HUD's Menu button opens it (GameScreen); the speed
// control's pause doesn't. GameScreen pauses the game while it is open. Restart asks first. Settings (UI-016) stacks
// its dialog above this one, so Esc or Done there comes back here. Quitting saves the run (PERSIST-003). In Endless,
// End run (MODE-003) asks first, then stops the run and the game-over summary opens.
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Settings } from '../Settings';

interface Props {
  open: boolean;
  onClose: () => void;
  cityName: string;
  onRestart: () => void;
  onQuit: () => void;
  /** Endless only: stops the run for good. */
  onEnd?: () => void;
  /** Opens the network summary (A11Y-004) over this dialog. */
  onSummary: () => void;
  /** A City Creator playtest (CITY-005): quitting goes back to the editor, and nothing is saved. */
  playtest?: boolean;
}

export function PauseMenu({ open, onClose, cityName, onRestart, onQuit, onEnd, onSummary, playtest }: Props) {
  const resume = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [ending, setEnding] = useState(false);
  const [settings, setSettings] = useState(false);
  const id = useId();

  useEffect(() => {
    if (open) resume.current?.focus(); // the Dialog child has opened it by now
  }, [open]);

  return (
    <>
      <Dialog open={open} onClose={onClose} size="sm" title="Paused">
        {/* p-1 keeps the focus rings clear of the dialog's scroll box */}
        <div className="-m-1 grid gap-2 p-1">
          <Button ref={resume} variant="primary" kbd="Esc" onClick={onClose}>
            Resume
          </Button>
          {onEnd && <Button onClick={() => setEnding(true)}>End run</Button>}
          <Button onClick={() => setConfirm(true)}>Restart</Button>
          <Button onClick={() => setSettings(true)}>Settings</Button>
          <Button onClick={onSummary}>Network summary</Button>
          <Button onClick={onQuit} aria-describedby={`${id}-saved`}>
            {playtest ? 'Back to editor' : 'Quit to menu'}
          </Button>
          <p id={`${id}-saved`} className="text-center text-sm text-text-2">
            {playtest ? 'A playtest isn’t saved.' : 'Your progress is saved.'}
          </p>
        </div>
      </Dialog>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        size="sm"
        title="Restart?"
        description={`This run ends and a new one starts in ${cityName}.`}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="danger" onClick={onRestart}>
              Restart
            </Button>
          </>
        }
      />
      {onEnd && (
        <Dialog
          open={ending}
          onClose={() => setEnding(false)}
          size="sm"
          title="End this run?"
          description="It stops here and can't be carried on. You'll see how it went."
          footer={
            <>
              <Button onClick={() => setEnding(false)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={() => {
                  setEnding(false);
                  onEnd();
                }}
              >
                End run
              </Button>
            </>
          }
        />
      )}
      <Settings open={settings} onClose={() => setSettings(false)} />
    </>
  );
}
