// Child process for the crash tests. Not product code (D-051).
// Writes rows in batches, one transaction per batch, and reports each
// committed batch on stdout only after COMMIT has returned.
import { open } from './driver.mjs';
import { writeSync } from 'node:fs';

const [dbPath, sync, batchSize, workerId, pauseMs = '0'] = process.argv.slice(2);
const pause = Number(pauseMs);
const db = open(dbPath);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=${sync}; PRAGMA busy_timeout=5000;`);
const insert = db.prepare('INSERT INTO rows (batch, seq, worker, payload) VALUES (?, ?, ?, ?)');
const size = Number(batchSize);
const payload = 'x'.repeat(200);
for (let batch = 0; ; batch++) {
  db.exec('BEGIN IMMEDIATE');
  for (let seq = 0; seq < size; seq++) insert.run(batch, seq, workerId, payload);
  db.exec('COMMIT');
  // Synchronous write so the parent sees the acknowledgement only after commit.
  writeSync(1, `${workerId}:${batch}\n`);
  if (pause > 0) await new Promise((r) => setTimeout(r, pause));
}
