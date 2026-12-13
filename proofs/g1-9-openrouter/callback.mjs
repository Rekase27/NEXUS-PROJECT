// OpenRouter sends the user back here with a one-time code. Hand it to the app
// and remove it from the address bar. Without the verifier, held only by the
// app's credential worker, the code can't be turned into a key.
const q = new URLSearchParams(location.search);
const data = { type: 'g1-9-or', code: q.get('code'), state: q.get('state'), error: q.get('error') };
history.replaceState(null, '', location.pathname);
const msg = document.getElementById('msg');
// Hand the code back every way that might work, and always show it so the user
// can paste it. The code is single-use, expires in minutes, and is useless
// without the verifier held by the app's worker.
const ways = [];
try { if (window.opener && !window.opener.closed) { window.opener.postMessage(data, location.origin); ways.push('window message'); } } catch {}
try { new BroadcastChannel('g1-9-or').postMessage(data); ways.push('broadcast'); } catch {}
if (data.code) {
  msg.textContent = `Code sent to the app (${ways.join(' and ') || 'no automatic way available'}). Return to the NEXUS app. If it still says "Signed in: no", copy this code and paste it there:`;
  const box = document.createElement('p'); box.className = 'out'; box.textContent = data.code;
  const btn = document.createElement('button'); btn.textContent = 'Copy code';
  btn.onclick = async () => { try { await navigator.clipboard.writeText(data.code); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select the code and copy it'; } };
  msg.after(box, btn);
} else msg.textContent = `OpenRouter did not return a code (${data.error || 'no code in the address'}). Return to the app and try again.`;
// On iOS the sign-in window covers the home-screen app with nothing to close it,
// so close it ourselves once the code is sent. If closing isn't allowed, the
// code stays on screen to paste.
if (ways.includes('window message')) setTimeout(() => window.close(), 800);
