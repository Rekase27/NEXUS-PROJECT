/** Where each step goes in the read-only picture of a workflow: a tree, from the top. */
import { stepOf, type Step, type Workflow } from './model.js';

export const BOX = { width: 168, height: 52, across: 24, down: 60 } as const;

export interface Box {
  readonly step: Step;
  readonly x: number;
  readonly y: number;
}
export interface Line {
  readonly from: Box;
  readonly to: Box;
  /** The branch, when it isn't the main path. */
  readonly label?: string;
}
export interface Layout {
  readonly boxes: readonly Box[];
  readonly lines: readonly Line[];
  readonly width: number;
  readonly height: number;
}

export const PORT_LABEL: Readonly<Record<string, string>> = {
  true: 'If true',
  false: 'If false',
  error: 'If it fails',
};
const ORDER = ['true', 'main', 'false', 'error'];

export function layout(wf: Workflow): Layout {
  const boxes: Box[] = [];
  const lines: Line[] = [];
  let right = 0; // The next free column.
  const seen = new Set<string>();
  const place = (step: Step, depth: number): Box => {
    seen.add(step.id);
    const children = wf.edges
      .filter((e) => e.from.node === step.id)
      .toSorted((a, b) => ORDER.indexOf(a.from.port) - ORDER.indexOf(b.from.port))
      .flatMap((e) => {
        const child = stepOf(wf, e.to.node);
        return child && !seen.has(child.id)
          ? [{ port: e.from.port, box: place(child, depth + 1) }]
          : [];
      });
    const first = children[0]?.box;
    const last = children.at(-1)?.box;
    let x: number;
    if (first && last) x = (first.x + last.x) / 2;
    else {
      x = right;
      right += BOX.width + BOX.across;
    }
    const box: Box = { step, x, y: depth * (BOX.height + BOX.down) };
    boxes.push(box);
    for (const c of children) {
      const label = PORT_LABEL[c.port];
      lines.push({ from: box, to: c.box, ...(label ? { label } : {}) });
    }
    return box;
  };
  const start = wf.nodes.find((n) => !wf.edges.some((e) => e.to.node === n.id));
  if (start) place(start, 0);
  return {
    boxes,
    lines,
    width: Math.max(BOX.width, ...boxes.map((b) => b.x + BOX.width)),
    height: Math.max(BOX.height, ...boxes.map((b) => b.y + BOX.height)),
  };
}
