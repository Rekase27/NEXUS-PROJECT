import { FullNotice } from '../data/FullNotice.js';
import { Button, Notice } from '../ui/index.js';
import { retry, type Session } from './session.js';

/** Why this window can't save, and what the user can do about it. */
export function StoreNotice({ session }: { readonly session: Session }) {
  if (session.kind === 'failed')
    return (
      <Notice tone="error" title="NEXUS couldn’t open its data">
        <p>{session.message}</p>
        <Button onClick={retry}>Try again</Button>
      </Notice>
    );
  if (session.kind !== 'open') return null;
  if (session.runtime.role === 'owner') return <FullNotice runtime={session.runtime} />;
  return (
    <Notice tone="warning" title="NEXUS is running in another window">
      <p>This window can only look. Close the other one, and this one takes over by itself.</p>
    </Notice>
  );
}
