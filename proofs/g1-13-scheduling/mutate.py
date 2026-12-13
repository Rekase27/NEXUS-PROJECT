# G1-13 mutation check: breaks each safeguard in a temporary copy and confirms
# the proof run catches it. Usage: python3 mutate.py (needs node on PATH).
import shutil, subprocess, os
here=os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src=os.path.basename(here); dst=src+'-mut-tmp'
M={
 'no duplicate guard (no UNIQUE, plain INSERT, random id)':[
   ('occurrence_id TEXT UNIQUE NOT NULL','occurrence_id TEXT NOT NULL'),
   ("INSERT OR IGNORE INTO requests (id, occurrence_id, workflow, status, pinned, gen, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)\").run(`req:${o.id}`","INSERT INTO requests (id, occurrence_id, workflow, status, pinned, gen, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)\").run(`req:${o.id}:${Math.random()}`")],
 'no occurrence-status guard (request may be raised again for a requested occurrence)':[
   ("SELECT * FROM occurrences WHERE status = 'due'","SELECT * FROM occurrences WHERE status IN ('due', 'requested')"),
   ("if (row.status === 'due') api._request(row, now);","if (row.status !== 'missed') api._request(row, now);")],
 'no occurrence-status guard AND no request key':[
   ("SELECT * FROM occurrences WHERE status = 'due'","SELECT * FROM occurrences WHERE status IN ('due', 'requested')"),
   ("if (row.status === 'due') api._request(row, now);","if (row.status !== 'missed') api._request(row, now);"),
   ('occurrence_id TEXT UNIQUE NOT NULL','occurrence_id TEXT NOT NULL'),
   ("INSERT OR IGNORE INTO requests (id, occurrence_id, workflow, status, pinned, gen, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)\").run(`req:${o.id}`","INSERT INTO requests (id, occurrence_id, workflow, status, pinned, gen, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)\").run(`req:${o.id}:${Math.random()}`")],
 'occurrence id not stable (includes the evaluation window)':[("id: `${s.id}@${y}-${pad(m)}-${pad(d)}T${s.at}[${s.tz}]`","id: `${s.id}@${y}-${pad(m)}-${pad(d)}T${s.at}[${s.tz}]#${fromExcl}`")],
 'occurrence id not stable AND cursor may move back':[("id: `${s.id}@${y}-${pad(m)}-${pad(d)}T${s.at}[${s.tz}]`","id: `${s.id}@${y}-${pad(m)}-${pad(d)}T${s.at}[${s.tz}]#${fromExcl}`"),("if (now > s.cursor_utc) fenced('cursor', () => db.prepare('UPDATE schedules SET cursor_utc = ? WHERE id = ? AND cursor_utc < ?').run(now, s.id, now));","fenced('cursor', () => db.prepare('UPDATE schedules SET cursor_utc = ? WHERE id = ?').run(now, s.id));")],
 'no fencing':[('if (cur !== gen) {','if (false) {')],
 'interrupted run is rerun automatically':[("ok ? 'awaiting_approval' : 'needs_attention'","'pending'")],
 'cursor may move back':[("if (now > s.cursor_utc) fenced('cursor', () => db.prepare('UPDATE schedules SET cursor_utc = ? WHERE id = ? AND cursor_utc < ?').run(now, s.id, now));","fenced('cursor', () => db.prepare('UPDATE schedules SET cursor_utc = ? WHERE id = ?').run(now, s.id));")],
 'no engine-version check on resume':[("ok ? 'awaiting_approval' : 'needs_attention'","'awaiting_approval'")],
}
for name,reps in M.items():
  shutil.rmtree(dst,ignore_errors=True); shutil.copytree(src,dst)
  p=os.path.join(dst,'sched.mjs'); s=open(p).read()
  for a,b in reps:
    assert a in s,(name,a[:60]); s=s.replace(a,b)
  open(p,'w').write(s)
  r=subprocess.run(['node','--no-warnings','run.mjs'],cwd=dst,capture_output=True,text=True,timeout=400)
  fails=[l[6:90] for l in r.stdout.splitlines() if l.startswith('FAIL')]
  print(f"{'CAUGHT' if fails else 'MISSED'} [{name}] exit={r.returncode} fails={len(fails)}"); [print('   ',f) for f in fails[:4]]
shutil.rmtree(dst,ignore_errors=True)
