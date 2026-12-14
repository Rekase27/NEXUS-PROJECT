# G1-9 desktop mutation check: breaks each safeguard in a temporary copy and
# confirms the proof run catches it. Runs the Linux backend and the broker only:
# the macOS and Windows backends are checked by the CI run, not mutated.
# Usage: python3 mutate.py (needs node)
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
K = 'keystore.mjs'
M = {
 'errors not cleaned': [("const redact = (s, key) => (key ? String(s).split(key).join('[key removed]') : String(s));", "const redact = (s) => String(s);")],
 'nodes can read the key': [("nodeView: Object.freeze({ call: b.call, status: b.status })", "nodeView: Object.freeze({ call: b.call, status: b.status, key: () => store.get(account) })")],
 'status shows the key': [("status() { return { provider: account, signedIn: store.get(account) !== null }; },", "status() { return { provider: account, signedIn: store.get(account) !== null, key: store.get(account) }; },")],
 'key file readable by others': [("const fd = fs.openSync(tmp, 'wx', 0o600);", "const fd = fs.openSync(tmp, 'wx', 0o644);"), ("fs.chmodSync(tmp, 0o600);", "fs.chmodSync(tmp, 0o644);")],
 'key folder open to others': [("fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700);", "fs.mkdirSync(dir, { recursive: true, mode: 0o755 }); fs.chmodSync(dir, 0o755);")],
 'request logged with its key': [("log(`call ${url} -> ${r.status} ${text.slice(0, 200)}`);", "log(`call ${url} key=${key} -> ${r.status} ${text.slice(0, 200)}`);")],
 'sign-out keeps the key': [("signOut() { store.remove(account);", "signOut() {")],
 'key cached in the data folder': [("signIn(key) { store.put(account, key);", "signIn(key) { store.put(account, key); log(`cached ${Buffer.from(key).toString('hex')}`); fs.writeFileSync(path.join(path.dirname(path.dirname(store.dir)), 'data', 'cache.json'), JSON.stringify({ key }));")],
}
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    if not os.path.exists(os.path.join(os.path.dirname(dst), 'g1-11-data-lifecycle')): raise SystemExit('needs ../g1-11-data-lifecycle')
    for a, b in reps:
        p = os.path.join(dst, K); s = open(p).read()
        assert a in s, (name, a[:60]); open(p, 'w').write(s.replace(a, b))
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
