/** The node library (Handover §4): search and categories. */
import { useState } from 'react';
import { Dialog, Icon, TextField } from '../ui/index.js';
import { STEP_KINDS, type StepKind } from './steps.js';

const CATEGORIES = ['Triggers', 'Logic', 'Data', 'Integrations', 'Files'] as const;

/** Every word typed must be in the name, the description or the other words. */
export function findSteps(search: string): readonly StepKind[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return STEP_KINDS.filter((k) => {
    const text = `${k.name} ${k.does} ${k.category} ${k.words}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function StepLibrary({
  where,
  onClose,
  onPick,
}: {
  /** Where the new step goes, in words. */
  readonly where: string;
  onClose(): void;
  onPick(kind: StepKind): void;
}) {
  const [search, setSearch] = useState('');
  const found = findSteps(search);
  return (
    <Dialog title="Add a step" open onClose={onClose} tall>
      <p className="row-detail">{where}</p>
      <TextField
        label="Search"
        type="search"
        placeholder="Web, file, check"
        value={search}
        data-own-undo=""
        onChange={(e) => setSearch(e.target.value)}
      />
      <p className="visually-hidden" role="status">
        {search && `${found.length} found`}
      </p>
      {found.length === 0 && <p>No step matches. Try another word.</p>}
      {CATEGORIES.map((category) => {
        const kinds = found.filter((k) => k.category === category);
        return (
          kinds.length > 0 && (
            <section key={category} className="library-group">
              <h3>{category}</h3>
              <ul>
                {kinds.map((k) => {
                  const start = category === 'Triggers';
                  return (
                    <li key={k.type}>
                      <button
                        type="button"
                        className="step"
                        disabled={start}
                        onClick={() => onPick(k)}
                      >
                        <span className="step-icon">
                          <Icon name={k.icon} />
                        </span>
                        <span className="step-text">
                          <span className="step-name">{k.name}</span>
                          <span className="row-detail">
                            {start ? 'This workflow already has its start.' : k.does}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )
        );
      })}
    </Dialog>
  );
}
