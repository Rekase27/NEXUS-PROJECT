/** What a workflow does outside NEXUS, one line each, for the user to agree to. */
import { effectKey } from '@nexus/data';
import type { WorkflowReview } from '@nexus/schema';
import { stepOf, type Workflow } from '../workflows/model.js';

export interface Line {
  /** As `reviewKeys` names it. */
  readonly key: string;
  readonly text: string;
}

export function doesLines(workflow: Workflow, review: WorkflowReview): Line[] {
  const name = (id: string) => `“${stepOf(workflow, id)?.name ?? id}”`;
  return [
    ...review.hosts.map((h) => ({ key: `host:${h}`, text: `Contacts ${h}` })),
    ...review.hostsDecidedAtRunTime.map((id) => ({
      key: 'host:*',
      text: `${name(id)} contacts an address that is worked out while it runs`,
    })),
    ...review.effects.map((e) => ({
      key: effectKey(e),
      text:
        e.effect === 'external'
          ? `${name(e.nodeId)} sends to ${e.host ?? 'that address'}, and can change something there`
          : `${name(e.nodeId)} makes a file, which you can then save`,
    })),
  ];
}
