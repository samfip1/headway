import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/ui/Button';

interface Props {
  title: string;
  body: string;
  action: string;
  onReset: () => void;
  children: ReactNode;
}

/** Catches a crash while rendering and shows a notice with one way out, instead of a blank page. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[Linesmith] crashed while rendering:', error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid h-full place-items-center p-8">
        <div className="flex max-w-md flex-col items-start gap-3 border-l-4 border-danger pl-5">
          <p className="text-micro text-text-3 uppercase">Service notice</p>
          <h1 className="font-display text-2xl font-bold">{this.props.title}</h1>
          <p className="text-text-2">{this.props.body}</p>
          <Button
            variant="primary"
            className="mt-2"
            onClick={() => {
              this.setState({ failed: false });
              this.props.onReset();
            }}
          >
            {this.props.action}
          </Button>
        </div>
      </div>
    );
  }
}
