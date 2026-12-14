# G1-11 backup encryption mutation check: breaks each safeguard in backup.mjs in
# a temporary copy and confirms the Node run catches it. Usage: python3 mutate.py
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
M = {
 'signature not checked': [("if (!(await T.verifySig(who.rec, await signedBytes(h, ct), file.sig)))", "if (false)")],
 'label not protected (signature and encryption ignore it)': [("const signedBytes = async (header, ct) => cat(enc.encode(T.canon(header) + '|'), await T.sha256(ct));", "const signedBytes = async (header, ct) => T.sha256(ct);"), ("additionalData: enc.encode(T.canon(header)) }, key, snapshot)", "}, key, snapshot)"), ("additionalData: enc.encode(T.canon(h)) }, key, T.unb64u(file.ct))", "}, key, T.unb64u(file.ct))")],
 'unknown devices accepted': [("if (!who) throw new Refused('unknown-device', 'not made by a device on your trusted list');\n  if (!(await", "if (!who) return { at: h.at, device: h.device, code: h.code, size: h.size, warning: null };\n  if (!(await")],
 'time after removal accepted': [("if (who.removedAt !== null && h.at >= who.removedAt) throw", "if (false) throw")],
 'removed-device warning dropped': [("warning: who.removedAt !== null ?", "warning: false ?")],
 'other environment accepted': [("if (h.env !== env) throw new Refused('other-environment');", "")],
 'newer format not recognised': [("if (!Number.isInteger(h.v) || h.v > VERSION) throw", "if (!Number.isInteger(h.v)) throw")],
 'code checksum not checked': [("if (sum[0] !== want[0] || sum[1] !== want[1]) throw", "if (false) throw")],
 'code not matched to the backup': [("if (!b || hex(a) !== hex(b)) throw", "if (false) throw")],
 'oldest backup offered first': [("ok.sort((x, y) => y.label.at - x.label.at);", "ok.sort((x, y) => x.label.at - y.label.at);")],
}
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    p = os.path.join(dst, 'backup.mjs'); s = open(p).read()
    for a, b in reps:
        assert a in s, (name, a[:60]); s = s.replace(a, b)
    open(p, 'w').write(s)
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
