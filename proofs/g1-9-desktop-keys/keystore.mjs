// G1-9 candidate: where the Node worker keeps an AI-provider key on macOS,
// Windows and a Linux server, and how workflow code uses it without seeing it.
// Proof code only; it selects nothing (security spec §6.2: desktop and server
// storage are Open). Fake keys only.
//
// Candidate rules (Proposed; ASSUMPTION where marked):
// 1. The key lives in the platform's own secure storage, outside the data
//    folder, so it is never in the store, an export or a backup of the store:
//    - macOS: a Keychain item (ASSUMPTION: through the `security` tool here; a
//      real app would call the Keychain API from its signed binary);
//    - Windows: DPAPI for the current user, the protected blob in a
//      device-local (not roaming) app folder;
//    - Linux server: a file readable only by the service's user (0600 in a
//      0700 folder). No keychain exists on a headless server.
// 2. The key never travels in a command line or an environment variable: it is
//    passed on stdin to the platform tools, and read back on stdout.
// 3. Workflow and AI nodes never get the key. They get the broker's node view
//    (call and status only), which sends a
//    request to the provider with the key added at the last moment, and
//    removes the key from anything that comes back (responses, errors, logs).
// 4. Replacing the key removes the old one; signing out deletes it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Every command run, kept so the checks can look for the key in arguments and
// environment variables.
export const commandLog = [];
function run(cmd, args, input) {
  commandLog.push({ cmd, args: [...args], env: { ...process.env } });
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', windowsHide: true });
  return { code: r.status, out: (r.stdout ?? '').replace(/\r?\n$/, ''), err: r.stderr ?? '' };
}
const SERVICE = 'nexus-ai-key';

// macOS Keychain. `keychain` is a keychain file (a throwaway one in the proof).
function macKeychain(keychain) {
  return {
    kind: 'macOS Keychain',
    put(account, key) {
      // `security -i` reads commands from stdin, so the key is not in any command line.
      const r = run('/usr/bin/security', ['-i'], `add-generic-password -U -a ${account} -s ${SERVICE} -w ${key} ${keychain}\n`);
      if (r.code !== 0 || /error/i.test(r.err)) throw new Error(`keychain write failed: ${r.err.trim()}`);
    },
    get(account) { const r = run('/usr/bin/security', ['find-generic-password', '-a', account, '-s', SERVICE, '-w', keychain]); return r.code === 0 ? r.out : null; },
    remove(account) { run('/usr/bin/security', ['delete-generic-password', '-a', account, '-s', SERVICE, keychain]); },
    files: () => [keychain],
  };
}

// Windows DPAPI (current user), with an app-specific extra secret ("entropy").
const PS = 'powershell.exe';
const psArgs = (script) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script];
const ENTROPY = 'nexus-ai-key-v1'; // ASSUMPTION: a fixed app value; it is not a secret.
const PROTECT = `Add-Type -AssemblyName System.Security; $k = [Console]::In.ReadToEnd(); $e = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($k), [Text.Encoding]::UTF8.GetBytes('${ENTROPY}'), 'CurrentUser'); [Console]::Out.Write([Convert]::ToBase64String($e))`;
const unprotect = (entropy) => `Add-Type -AssemblyName System.Security; $b = [Convert]::FromBase64String([Console]::In.ReadToEnd()); $d = [Security.Cryptography.ProtectedData]::Unprotect($b, [Text.Encoding]::UTF8.GetBytes('${entropy}'), 'CurrentUser'); [Console]::Out.Write([Text.Encoding]::UTF8.GetString($d))`;
function winDpapi(dir) {
  const f = (a) => path.join(dir, `${a}.dpapi`);
  return {
    kind: 'Windows DPAPI (current user)',
    put(account, key) {
      const r = run(PS, psArgs(PROTECT), key);
      if (r.code !== 0 || !r.out) throw new Error(`DPAPI protect failed: ${r.err.trim()}`);
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f(account) + '.tmp', r.out); fs.renameSync(f(account) + '.tmp', f(account));
    },
    get(account, entropy = ENTROPY) {
      let blob; try { blob = fs.readFileSync(f(account), 'utf8'); } catch { return null; }
      const r = run(PS, psArgs(unprotect(entropy)), blob); return r.code === 0 && r.out ? r.out : null;
    },
    remove(account) { fs.rmSync(f(account), { force: true }); },
    files: () => (fs.existsSync(dir) ? fs.readdirSync(dir).map((x) => path.join(dir, x)) : []),
  };
}

// Linux server: a file only the service's user can read.
function linuxFile(dir) {
  const f = (a) => path.join(dir, `${a}.key`);
  return {
    kind: 'Linux file, owner-only (0600 in a 0700 folder)',
    put(account, key) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700);
      const tmp = f(account) + '.' + crypto.randomBytes(4).toString('hex');
      const fd = fs.openSync(tmp, 'wx', 0o600); fs.writeSync(fd, key); fs.fsyncSync(fd); fs.closeSync(fd);
      fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, f(account));
    },
    get(account) { try { return fs.readFileSync(f(account), 'utf8'); } catch { return null; } },
    remove(account) { fs.rmSync(f(account), { force: true }); },
    files: () => (fs.existsSync(dir) ? fs.readdirSync(dir).map((x) => path.join(dir, x)) : []),
    dir,
  };
}

export function keyStore({ platform = process.platform, deviceDir }) {
  if (platform === 'darwin') {
    const kc = path.join(deviceDir, 'nexus-proof.keychain-db');
    fs.mkdirSync(deviceDir, { recursive: true });
    if (!fs.existsSync(kc)) {
      const pw = crypto.randomBytes(12).toString('hex'); // the throwaway keychain's own password, not the AI key
      run('/usr/bin/security', ['create-keychain', '-p', pw, kc]);
      run('/usr/bin/security', ['unlock-keychain', '-p', pw, kc]);
    }
    return macKeychain(kc);
  }
  if (platform === 'win32') return winDpapi(path.join(deviceDir, 'keys'));
  return linuxFile(path.join(deviceDir, 'keys'));
}

// Rule 3: the broker. Nodes get `call` and `status` only.
export function broker(store, { account, log }) {
  const redact = (s, key) => (key ? String(s).split(key).join('[key removed]') : String(s));
  const b = {
    signIn(key) { store.put(account, key); log(`signed in to ${account}`); },
    signOut() { store.remove(account); log(`signed out of ${account}`); },
    status() { return { provider: account, signedIn: store.get(account) !== null }; },
    async call(url, body) {
      const key = store.get(account);
      if (!key) { log('call refused: not signed in'); return { ok: false, error: 'not signed in' }; }
      try {
        const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
        const text = redact(await r.text(), key);
        log(`call ${url} -> ${r.status} ${text.slice(0, 200)}`);
        return { ok: r.ok, status: r.status, body: text };
      } catch (e) { const m = redact(e.message, key); log(`call failed: ${m}`); return { ok: false, error: m }; }
    },
  };
  return Object.freeze({ signIn: b.signIn, signOut: b.signOut, nodeView: Object.freeze({ call: b.call, status: b.status }) });
}
