# G1-13 fallback mutation check: breaks each safeguard in fallback.mjs in a
# temporary copy and confirms the proof run catches it. Usage: python3 mutate.py
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
M = {
 'preference before eligibility': [("const pick = order.map((id) => eligible.find((rt) => rt.id === id)).find(Boolean) ?? null;", "const pick = order.map((id) => runtimes.find((rt) => rt.id === id)).find(Boolean) ?? null;")],
 'trust not checked': [("if (!trusted.has(rt.id)) return '3 trust: not on the trusted device list';", "")],
 'run permission not checked': [("if (!rt.runPermitted) return", "if (false) return")],
 'freshness not checked': [("if (now - rt.lastSeen > FRESH_MS) return", "if (false) return")],
 'locality not checked': [("for (const res of wf.local ?? []) if (!rt.resources.has(res)) return", "for (const res of []) return")],
 'connector compatibility not checked': [("if (!(rt.connectors[con] ?? []).includes(v)) return", "if (false) return")],
 'workspace preference before workflow preference': [("[...(wf.prefer ?? []), ...(prefs.workspace ?? []),", "[...(prefs.workspace ?? []), ...(wf.prefer ?? []),")],
 'hard-coded ranking (ignores the default order)': [("...(prefs.default ?? [])]", "...[...(prefs.default ?? [])].sort()]")],
 'queue never expires': [("if (now - r.queuedAt > QUEUE_EXPIRY_MS)", "if (false)")],
 'user not told when queued': [("notify({ run: r.run, event: 'queued: no eligible runtime', reasons });", ";")],
 'active run moved when its runtime is lost': [("r.status = 'needs_attention'; r.note = `${why}; not moved to another runtime`;", "r.status = 'queued'; r.owner = undefined;")],
 'ledger not fenced': [("if (g !== gen) {", "if (false) {")],
 'runtime does not re-check offers': [("for (const c of a.capabilities) if (!rt.verifiedCapabilities.has(c)) return", "for (const c of []) return")],
 'repeated offer runs again': [("if (rt.owned.has(key)) return { ok: true, duplicate: true };", "")],
 'runtime ignores coordinator generation': [("if (a.coordinatorGen < rt.highestGen) return", "if (false) return")],
 'no immediate fallback after a rejection': [("L.write(gen, () => { r.status = 'queued'; r.tried.push(pick.id); r.lastRejection = ack.why; });\n        }", "L.write(gen, () => { r.status = 'queued'; r.tried.push(pick.id); r.lastRejection = ack.why; }); break;\n        }")],
 'rejected runtimes never retried': [("        r.tried = [];\n", "        r.tried ??= [];\n")],
}
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    p = os.path.join(dst, 'fallback.mjs'); s = open(p).read()
    for a, b in reps:
        assert a in s, (name, a[:60]); s = s.replace(a, b)
    open(p, 'w').write(s)
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
