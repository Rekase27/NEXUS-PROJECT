import { useState } from 'react';
import { isInstalled } from '../device.js';
import { Badge, Button, Loading, Notice, Row } from '../ui/index.js';
import { reportText, runDeviceCheck, type DeviceReport } from './device-check.js';

export default function DeviceCheck() {
  const [step, setStep] = useState<string>();
  const [report, setReport] = useState<DeviceReport>();
  const [copied, setCopied] = useState<'yes' | 'failed'>();
  const run = async () => {
    setReport(undefined);
    setCopied(undefined);
    setStep('Starting');
    setReport(await runDeviceCheck({ installed: isInstalled(), onStep: setStep }));
    setStep(undefined);
  };
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => setCopied('yes'),
      () => setCopied('failed'),
    );
  const failed = report?.results.filter((r) => !r.pass).length ?? 0;
  return (
    <>
      <div className="panel-body">
        <p>
          Tests how well this device keeps data and recovers, using made-up data. It doesn’t touch
          your data or send anything.
        </p>
        {step ? (
          <Loading>{step}</Loading>
        ) : (
          <Button onClick={() => void run()}>{report ? 'Check again' : 'Check this device'}</Button>
        )}
        {report && (
          <Notice
            tone={failed ? 'error' : 'success'}
            title={
              failed ? `${failed} of ${report.results.length} checks failed` : 'All checks passed'
            }
          >
            <Button onClick={() => void copy(reportText(report))}>
              {copied === 'yes' ? 'Report copied' : 'Copy report'}
            </Button>
            {copied === 'failed' && (
              <p>The browser didn’t allow copying. Take a screenshot instead.</p>
            )}
          </Notice>
        )}
      </div>
      {report && (
        <ul>
          {report.results.map((r) => (
            <Row key={r.name} title={r.name} detail={r.detail}>
              <Badge tone={r.pass ? 'success' : 'error'} icon={r.pass ? 'check' : 'error'}>
                {r.pass ? 'Passed' : 'Failed'}
              </Badge>
            </Row>
          ))}
        </ul>
      )}
    </>
  );
}
