import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  remoteName: string;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class RemoteErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Remote module failed to load',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error(`[Shell ErrorBoundary] ${this.props.remoteName} crashed:`, error, errorInfo);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid={`fallback-${this.props.remoteName}`}
          style={{
            margin: '24px auto',
            maxWidth: '960px',
            padding: '20px',
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            borderRadius: '10px',
            color: '#92400e',
          }}
        >
          <h3 style={{ marginTop: 0 }}>{this.props.remoteName} is temporarily unavailable</h3>
          <p style={{ marginBottom: 0, fontSize: '14px' }}>
            The rest of ShopLite remains operational. ({this.state.errorMessage})
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}
