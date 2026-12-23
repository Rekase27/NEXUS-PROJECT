import { Component, type ReactNode } from 'react';
import { Notice } from './index.js';

/** One page that can't be drawn doesn't take the whole app with it. */
export class PageGuard extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <Notice tone="error" title="This page can’t be shown">
        <p>Your data hasn’t changed. Go to another area, or close NEXUS and open it again.</p>
      </Notice>
    ) : (
      this.props.children
    );
  }
}
