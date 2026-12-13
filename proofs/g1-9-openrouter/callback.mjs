// OpenRouter sends the user back here with a one-time code. Hand it to the app
// and remove it from the address bar. Without the verifier, held only by the
// app's credential worker, the code can't be turned into a key.
const q = new URLSearchParams(location.search);
const data = { type: 'g1-9-or', code: q.get('code'), state: q.get('state'), error: q.get('error') };
history.replaceState(null, '', location.pathname);
const msg = document.getElementById('msg');
if (window.opener && !window.opener.closed) {
  window.opener.postMessage(data, location.origin);
  msg.textContent = 'Signed in. You can close this window and return to the app.';
  window.close();
} else {
  // No way back to the app's window (iOS can cut the link when the sign-in
  // passes through another site). Try a broadcast, and also show the code so
  // the user can paste it into the app. The code is single-use, expires in
  // minutes, and is useless without the verifier held by the app's worker.
  new BroadcastChannel('g1-9-or').postMessage(data);
  if (data.code) {
    msg.textContent = 'Return to the NEXUS app. If it still says "Signed in: no", copy this code and paste it there:';
    const box = document.createElement('p'); box.className = 'out'; box.textContent = data.code;
    const btn = document.createElement('button'); btn.textContent = 'Copy code';
    btn.onclick = async () => { try { await navigator.clipboard.writeText(data.code); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select the code and copy it'; } };
    msg.after(box, btn);
  } else msg.textContent = `OpenRouter did not return a code (${data.error || 'no code'}). Return to the app and try again.`;
}
