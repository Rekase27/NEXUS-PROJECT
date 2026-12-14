# G1-11 mutation check: breaks each safeguard in a temporary copy and confirms
# the Node proof run catches it. Usage: python3 mutate.py (needs node).
import shutil, subprocess, os
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.dirname(here))
src = os.path.basename(here); dst = src + '-mut-tmp'
L, K = 'lifecycle.mjs', 'pack.mjs'
M = {
 'export strips nothing': [(K, "export function strip(v, removed = [], at = '') {", "export function strip(v, removed = [], at = '') { return v;")],
 'credential references not stripped': [(K, "^(credentialRef|credential_ref|", "^(")],
 'checksum not checked': [(K, "if ((await hashOf(rest)) !== integrity.digest)", "if (false)")],
 'newer format accepted': [(K, "if (pkg.version > SUPPORTED_VERSION)", "if (false)")],
 'secrets not looked for on import': [(K, "const hits = findForbidden(b);", "const hits = [];")],
 'conflicts silently skipped': [(K, "else p.conflicts.push(", "else p.skip.push(w.id); if (0) p.conflicts.push(")],
 'imported workflows switched on': [(L, "VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, ?)", "VALUES (?, ?, ?, ?, ?, 1, NULL, NULL, ?)")],
 'imported unfinished runs keep their status': [(L, "P.FINAL.includes(r.status) ? r.status : 'imported_history'", "r.status"), (K, "status: FINAL.includes(r.status) ? r.status : 'not finished when exported'", "status: r.status")],
 'import not one transaction': [(L, "      tx(db, () => {\n        for (const w of pkg.body.workflows)", "      ((f) => f())(() => {\n        for (const w of pkg.body.workflows)")],
 'cleanup ignores unfinished and uncertain runs': [(L, "AND NOT (${UNSETTLED})`).all(cut)", "`).all(cut)")],
 'one retention setting for every category': [(L, "if (days[c] != null) out.deleted[c] = Number(db.prepare(`DELETE FROM ${c} WHERE at < ?`).run(now - days[c] * DAY).changes);", "if ((days.diagnostics ?? days[c]) != null) out.deleted[c] = Number(db.prepare(`DELETE FROM ${c} WHERE at < ?`).run(now - (days.diagnostics ?? days[c]) * DAY).changes);")],
 'no secure_delete': [(L, "openDb(file, { secureDelete = true } = {})", "openDb(file, { secureDelete = false } = {})")],
 'log not checkpointed after delete': [(L, "const flush = () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)');", "const flush = () => {};")],
 'workflow with unfinished runs deleted': [(L, "if (open.length) return {", "if (false) return {")],
 'backup by file copy': [(L, "db.prepare('VACUUM INTO ?').run(to);", "fs.copyFileSync(file, to);")],
 'backup checksum not checked': [(L, "if (fileHash(from) !== want)", "if (false)")],
 'restored unfinished runs not stopped for review': [(L, "SET status = 'needs_attention', note = 'restored from a backup", "SET note = 'restored from a backup")],
 'no safety copy': [(L, "fs.renameSync(file, safety);", "fs.rmSync(file);")],
}
for name, reps in M.items():
    shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
    for f, a, b in reps:
        p = os.path.join(dst, f); s = open(p).read()
        assert a in s, (name, a[:60]); open(p, 'w').write(s.replace(a, b))
    r = subprocess.run(['node', '--no-warnings', 'run.mjs'], cwd=dst, capture_output=True, text=True, timeout=300)
    fails = [l[6:80] for l in r.stdout.splitlines() if l.startswith('FAIL')]
    print(f"{'CAUGHT' if fails else ('CRASH ' if r.returncode else 'MISSED')} [{name}] fails={len(fails)}" + (f"  e.g. {fails[0]}" if fails else ''))
shutil.rmtree(dst, ignore_errors=True)
