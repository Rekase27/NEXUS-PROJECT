# G1-6 mutation check: breaks each safeguard in trust.mjs in a temporary copy
# and confirms the proof run catches it. Usage: python3 mutate.py (needs node).
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
M = {
 'signatures not checked': [("if (s.kind === 'es256') return await subtle.verify(SIG, key, unb64u(s.sig), bytes);", "if (s.kind === 'es256') return true;")],
 'passkey: Face ID flag not checked': [("if (!(flags & 0x01) || !(flags & 0x04)) return false;", "if (!(flags & 0x01)) return false;")],
 'passkey: challenge not checked': [("cd.challenge !== b64u(await sha256(bytes)) || ", "")],
 'passkey: website not checked': [("if (!eq(ad.slice(0, 32), await sha256(rec.rpId))) return false;", ""), ("|| cd.origin !== rec.origin", "")],
 'environment not checked': [("if (e.body?.env !== env) reject(h, 'other environment');", ";")],
 'pairing may grant more than membership': [("if (b.subject.scope !== MEMBER_SCOPE) r = 'pairing may not grant more than membership';\n            else if", "if")],
 'removed signer on another branch kept': [("drop(h, 'signer was removed on another branch');", ";")],
 'last other device may be removed': [("else if (b.target !== b.signer && [...trusted.keys()].filter((k) => k !== b.target).every((k) => k === b.signer)) r = 'removing the last other device needs the recovery code';", "")],
 'one-per-branch removals allowed': [("drop(h, 'removals on separate branches would leave one device alone; needs the recovery code');", ";")],
 'recovery code reusable on two branches': [("for (const h of hs) drop(h, 'recovery code used twice');", ";")],
 'old recovery code still accepted': [("recovery = b.recovery; }\n        } else r = 'unknown entry type';", "}\n        } else r = 'unknown entry type';")],
 'pairing words ignore the trusted key': [("unb64u(pubNew), unb64u(pubTrusted)));", "unb64u(pubNew)));")],
 'pairing code reusable': [("if (used.has(offer.secret)) return { ok: false, why: 'code already used' };", "")],
 'pairing code never expires': [("if (now > offer.exp) return { ok: false, why: 'code expired' };", "")],
 'stale list accepted': [("if (now - lastConfirmedAt > MAX_STALE_MS) return", "if (false) return")],
 'private key extractable': [("const kp = await subtle.generateKey(ALG, false,", "const kp = await subtle.generateKey(ALG, true,")],
 'new device key not proved': [("return verifySig({ id, pub: offer.pub,", "return true || verifySig({ id, pub: offer.pub,")],
}
out = []
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    p = os.path.join(dst, 'trust.mjs'); s = open(p).read()
    for a, b in reps:
        assert a in s, (name, a[:60]); s = s.replace(a, b)
    open(p, 'w').write(s)
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
