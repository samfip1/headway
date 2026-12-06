// Shared label wiring for the form controls (UI-003): ids for the control, its hint and its error, and the
// aria-describedby that ties them together. An error marks the control invalid (danger ring plus message).
import { useId, type ReactNode } from 'react';

export interface FieldProps {
  /** Visible label; also the accessible name. */
  label: ReactNode;
  /** A short note under the control. */
  hint?: ReactNode;
  /** Shown under the control in the danger colour; sets aria-invalid. */
  error?: ReactNode;
}

export function useField({ hint, error }: Pick<FieldProps, 'hint' | 'error'>) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return {
    id,
    hintId,
    errorId,
    describedBy: [errorId, hintId].filter(Boolean).join(' ') || undefined,
    invalid: error ? true : undefined,
  };
}

/** The hint and error lines under a control. */
export function FieldNotes({
  hint,
  error,
  hintId,
  errorId,
}: Pick<FieldProps, 'hint' | 'error'> & { hintId?: string | undefined; errorId?: string | undefined }) {
  return (
    <>
      {error && (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-xs text-text-3">
          {hint}
        </p>
      )}
    </>
  );
}
