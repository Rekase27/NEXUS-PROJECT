// Child process for the conditional-claim test. Not product code (D-051).
// Waits for a shared start time, then claims records in a random order,
// pausing 1 ms between claims.
import { open } from './driver.mjs';
const [dbPath, me, runs, startAt] = process.argv.slice(2);
const db = open(dbPath);
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=10000;');
const claim = db.prepare('UPDATE runs SET owner = ? WHERE id = ? AND owner IS NULL');
const order = [...Array(Number(runs)).keys()].sort(() => Math.random() - 0.5);
while (Date.now() < Number(startAt)) { /* wait for the shared start */ }
let won = 0;
for (const id of order) {
  if (claim.run(me, id).changes === 1) won++;
  await new Promise((r) => setTimeout(r, 1)); // let other claimants in (see C1)
}
process.stdout.write(String(won));
