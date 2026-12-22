import { useEffect, useRef, useState } from 'react';
import { AREAS, useArea, type Area, type AreaId } from './areas/index.js';
import { Dialog, Icon, IconButton } from './ui/index.js';
import './shell.css';

/** A phone's tab bar holds five items; these two move into More. */
const UNDER_MORE: readonly AreaId[] = ['ai', 'integrations'];

function NavLink({ area, current }: { readonly area: Area; readonly current: boolean }) {
  return (
    <a className="nav-item" href={`#/${area.id}`} aria-current={current ? 'page' : undefined}>
      <Icon name={area.icon} />
      {area.name}
    </a>
  );
}

export function App() {
  const areaId = useArea();
  const area = AREAS.find((a) => a.id === areaId) as Area;
  const [navOpen, setNavOpen] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(areaId);

  useEffect(() => {
    document.title = areaId === 'home' ? 'NEXUS' : `${area.name}, NEXUS`;
    if (shown.current === areaId) return;
    shown.current = areaId;
    // After a move, start reading and tabbing from the new area.
    scrollTo(0, 0);
    heading.current?.focus();
  }, [areaId, area]);

  useEffect(() => {
    // Safari skips links when you press Tab, so every area also has a key.
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as Element | null)?.closest?.(
        'input:not([type=radio]), textarea, select',
      );
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typing) return;
      if (document.querySelector('dialog[open]')) return;
      const target = AREAS[Number(/^Digit([1-6])$/.exec(e.code)?.[1] ?? 0) - 1];
      if (!target) return;
      e.preventDefault();
      location.hash = `#/${target.id}`;
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="shell" data-nav={navOpen ? 'open' : 'rail'}>
      <button type="button" className="button skip" onClick={() => heading.current?.focus()}>
        Skip to content
      </button>
      <nav className="nav" aria-label="Areas">
        <div className="nav-head">
          <span className="nav-name">NEXUS</span>
          <IconButton
            icon="sidebar"
            label={navOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            onClick={() => setNavOpen(!navOpen)}
          />
        </div>
        <ul>
          {AREAS.map((a) => (
            <li key={a.id} data-wide-only={UNDER_MORE.includes(a.id) ? '' : undefined}>
              <NavLink area={a} current={a.id === areaId} />
            </li>
          ))}
          <li data-narrow-only="">
            <button
              type="button"
              className="nav-item"
              aria-haspopup="dialog"
              aria-current={UNDER_MORE.includes(areaId) ? 'page' : undefined}
              onClick={() => setMoreOpen(true)}
            >
              <Icon name="more" />
              More
            </button>
          </li>
        </ul>
      </nav>
      <Dialog title="More" open={moreOpen} onClose={() => setMoreOpen(false)}>
        <ul onClick={() => setMoreOpen(false)}>
          {AREAS.filter((a) => UNDER_MORE.includes(a.id)).map((a) => (
            <li key={a.id}>
              <a className="more-item" href={`#/${a.id}`}>
                <Icon name={a.icon} />
                {a.name}
              </a>
            </li>
          ))}
        </ul>
      </Dialog>
      <main className="main">
        <div className="main-inner">
          <h1 ref={heading} tabIndex={-1}>
            {area.name}
          </h1>
          <area.View key={areaId} />
        </div>
      </main>
    </div>
  );
}
