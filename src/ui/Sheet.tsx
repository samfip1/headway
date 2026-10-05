import { Dialog, type DialogProps } from './Dialog';

/** A Dialog anchored to the right edge on desktop and the bottom on phones (Pulse panel, replay inspector). */
export const Sheet = (props: Omit<DialogProps, 'placement'>) => <Dialog {...props} placement="sheet" />;
