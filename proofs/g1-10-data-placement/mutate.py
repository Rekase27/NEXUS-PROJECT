# G1-10 mutation check: breaks each safeguard in place.mjs in a temporary copy
# and confirms the proof run catches it. Usage: python3 mutate.py (needs node).
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
M = {
 'whole guard off': [("if (guard) {", "if (false) {")],
 'foreign copies not detected': [("if (m.owner_device !== deviceId) state = 'foreign';\n    else if", "if")],
 'rollback not detected': [("else if (older({ gen: m.gen, seq: m.seq }, hw)) state = 'rolledBack';", "")],
 'lost device record not detected': [("else if (!hw) state = 'unverified';", "else if (false) state = 'unverified';"), ("older({ gen: m.gen, seq: m.seq }, hw)", "hw && older({ gen: m.gen, seq: m.seq }, hw)")],
 'change counter not compared': [("a.gen < b.gen || (a.gen === b.gen && a.seq < b.seq)", "a.gen < b.gen")],
 'adoption keeps waiting runs runnable': [("if (!FINAL.has(r.status)) db.prepare", "if (!FINAL.has(r.status) && r.status !== 'pending') db.prepare")],
 'credential stored in the data folder': [("const secret = device.credential(wf.credential_ref);", "const secret = device.credential(wf.credential_ref); db.exec(\"CREATE TABLE IF NOT EXISTS cache (v)\"); db.prepare('INSERT INTO cache VALUES (?)').run(secret);")],
 'export carries the credential reference': [("workflows: db.prepare('SELECT id, name FROM workflows')", "workflows: db.prepare('SELECT id, name, credential_ref FROM workflows')")],
 'import keeps unfinished runs runnable': [("FINAL.has(r.status) ? r.status : 'imported_history'", "FINAL.has(r.status) ? r.status : 'pending'"), ("FINAL.has(r.status) ? r : { ...r, status: 'not finished when exported' }", "r")],
 'links not resolved': [("const real = resolve(p), h = resolve(home);", "const real = path.resolve(p), h = resolve(home);")],
}
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    p = os.path.join(dst, 'place.mjs'); s = open(p).read()
    for a, b in reps:
        assert a in s, (name, a[:60]); s = s.replace(a, b)
    open(p, 'w').write(s)
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
