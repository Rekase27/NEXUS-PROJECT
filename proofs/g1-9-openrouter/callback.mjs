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
  new BroadcastChannel('g1-9-or').postMessage(data);
  msg.textContent = 'Sent to the NEXUS test through a broadcast. Return to the app.';
}
