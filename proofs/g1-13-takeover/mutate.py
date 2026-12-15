# G1-13 takeover mutation check: breaks each safeguard in takeover.mjs in a
# temporary copy and confirms the proof run catches it. Usage: python3 mutate.py
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
M = {
 'takes over from a healthy device': [("if (pong?.healthy) {", "if (false) {")],
 'eligibility not checked': [("if (cannot.length) {", "if (false) {")],
 'ledger not fenced': [("if (r.gen !== gen) {", "if (false) {")],
 'ownership not compare-and-set': [("if (r.gen !== expectedGen) return null;", "")],
 'generation read late (race)': [("gen = L.takeOwnership(run, seenGen, me.id);", "gen = L.takeOwnership(run, r.gen, me.id);")],
 'no check before sending': [("L.write(run, gen, () => {}); // check ownership right before sending (G1-5)", ";")],
 'uncertain step assumed not sent': [("const seen = verify ? W.lookup(op) : 'not-happened';", "const seen = 'not-happened';")],
 'uncertain step assumed done': [("const seen = verify ? W.lookup(op) : 'not-happened';", "const seen = 'happened';")],
 'cannot-tell treated as safe': [("else unresolved.push(s.id);", "else delete r.progress[s.id];")],
 'may-still-be-running ignored': [("if (mayStillRun && inFlightGuard) {", "if (false) {")],
 'done steps repeated': [("if (p?.outcome) continue; // done steps are never repeated", "")],
 'service does not deduplicate': [("if (op.kind === 'checkable' && seen.has(op.key)) return", "if (false) return")],
 'untrusted device chosen': [("d.id !== failedId && d.trusted && d.runPermitted", "d.id !== failedId && d.runPermitted"), ("&& d.trusted && d.runPermitted;", "&& d.runPermitted;")],
 'user order ignored': [("const rest = order.filter(", "const rest = [...order].reverse().filter(")],
 'ledger outage treated as no owner': [("catch { return pause('ownership cannot be established: the ledger is unreachable'); }", "catch { gen = 2; }")],
}
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    p = os.path.join(dst, 'takeover.mjs'); s = open(p).read()
    for a, b in reps:
        assert a in s, (name, a[:60]); s = s.replace(a, b)
    open(p, 'w').write(s)
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
