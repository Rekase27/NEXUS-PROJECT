/** Every shared component in every state, for tests and design review. Never part of the app. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Badge,
  Button,
  CapabilityLabel,
  Checkbox,
  Dialog,
  EmptyState,
  IconButton,
  Loading,
  Notice,
  Panel,
  Row,
  Segmented,
  SelectField,
  Switch,
  TextField,
} from './ui/index.js';
import './tokens.css';
import './base.css';
import './shell.css';

function Gallery() {
  const [on, setOn] = useState(true);
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState('a');
  return (
    <main className="main">
      <div className="main-inner">
        <h1>Components</h1>
        <Panel title="Buttons">
          <div className="panel-body">
            <Button kind="primary">Run workflow</Button>
            <Button icon="file">Export</Button>
            <Button kind="quiet">Show details</Button>
            <Button kind="danger">Delete workflow</Button>
            <Button kind="primary" disabled>
              Not possible now
            </Button>
            <IconButton icon="settings" label="Settings" />
          </div>
        </Panel>
        <Panel title="Fields">
          <div className="panel-body">
            <TextField label="Name" hint="Shown in your workspace." placeholder="Daily price" />
            <TextField
              label="Web address"
              defaultValue="htp://example"
              error="Start the address with https://"
            />
            <TextField label="Locked" defaultValue="Can’t be changed" disabled />
            <SelectField label="Method">
              <option>GET</option>
              <option>POST</option>
            </SelectField>
            <Checkbox label="Include run history" checked={on} onChange={setOn} />
            <Switch label="Keep detailed logs" checked={on} onChange={setOn} />
            <Switch label="Off" checked={false} onChange={() => undefined} />
            <Segmented
              label="View"
              value={size}
              onChange={setSize}
              options={[
                { value: 'a', label: 'Path' },
                { value: 'b', label: 'Data' },
              ]}
            />
          </div>
        </Panel>
        <Panel title="Status">
          <ul>
            {(['available', 'simulated', 'planned', 'unavailable', 'limited'] as const).map((c) => (
              <Row key={c} title="Capability" detail="With its label">
                <CapabilityLabel is={c} />
              </Row>
            ))}
            <Row title="Run">
              <Badge tone="error" icon="error">
                Failed
              </Badge>
            </Row>
          </ul>
        </Panel>
        {(['neutral', 'info', 'success', 'warning', 'error'] as const).map((t) => (
          <Notice key={t} tone={t} title={`A ${t} notice`}>
            <p>What happened, and what to do next.</p>
          </Notice>
        ))}
        <Loading>Checking the file</Loading>
        <EmptyState
          title="No workflows yet"
          action={
            <Button kind="primary" onClick={() => setOpen(true)}>
              Create workflow
            </Button>
          }
        >
          <p>Create one to start.</p>
        </EmptyState>
        <Dialog
          title="Create workflow"
          open={open}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button kind="primary" onClick={() => setOpen(false)}>
                Create
              </Button>
            </>
          }
        >
          <TextField label="Workflow name" />
        </Dialog>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(<Gallery />);
