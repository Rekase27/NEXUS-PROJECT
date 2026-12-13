# G1-9: real OpenRouter test (D-059 condition)

**Proof code only.** It isn't product code. The product owner chose OpenRouter's browser sign-in for the PWA, with the key held in memory only (D-059, 13 December 2026), on condition that a real-provider test confirms it. The owner asked for this test page on 13 December 2026 (D-060). The fake-provider proof it follows is in [`../g1-9-ai-auth`](../g1-9-ai-auth/README.md).

It uses **the owner's own OpenRouter account and credits**, and it runs only when the owner signs in on their device. Claude never sees the password or the key.

- **Key limits:** the page asks OpenRouter for a **US$1 limit** and a **1-hour expiry**. On the consent screen the owner can keep or change them.
- **Spending:** one test prompt goes to the cheapest model, a free one if OpenRouter lists one, with at most 16 tokens back.
- **Where the key goes:** a dedicated credential worker holds it in memory and sends it only to `openrouter.ai`.
- **What reaches the page:** only selected fields: the limit, the expiry, usage, and the model reply. It never gets the key or its label, which shows part of the key.
- **The report:** it never contains the key.
- **The page's content security policy** allows only its own scripts and styles, and connections to `openrouter.ai`. That also tries the mitigation for G1-9 finding F4 on the device.

## Run it

1. In Safari, open `https://rekase27.github.io/NEXUS-PROJECT/proofs/g1-9-openrouter/`, then **Add to Home Screen**.
2. Open it from the home screen and follow sections 1 to 4 on the page:
   - **Sign in:** keep the US$1 limit and 1-hour expiry.
   - **Run checks.**
   - **Revoke the key:** on openrouter.ai, then tap **Is the key refused?**
   - **Close and reopen:** close the app, open it again, then tap **Check after reopening**.
3. Copy the report after each step that needs it. Paste it in the chat.

To be safe, revoke the key on openrouter.ai in step 3 even if something fails. It expires in one hour anyway, if you kept that setting.

## What is already known (13 December 2026)

| Question | Answer | Source |
|---|---|---|
| Does OpenRouter accept calls from a web page (CORS)? | **Yes, at the header level.** From this container, with a GitHub Pages `Origin`: `GET /api/v1/models` answered with `access-control-allow-origin: *`. Preflights for `POST /api/v1/chat/completions` and `POST /api/v1/auth/keys` allowed any origin, the `Authorization` and `Content-Type` headers, and `POST`. The device run confirms it in Safari. | Response headers, checked 13 December 2026 |
| Can the app revoke its own key on sign-out? | **No.** The routes that delete or disable a key "reject regular API keys and must be called with a Management API key", and a sign-in key is a regular key. The user revokes it on openrouter.ai, or it expires. | [Management API keys](https://openrouter.ai/docs/guides/overview/auth/management-api-keys) |
| Does the model list need a key? | No: it answered `200` without one. | Same check |

The second answer conflicted with D-059, which said the app revokes the key on sign-out. **Decided (D-061):** sign-out forgets the key and links the user to delete it on openrouter.ai. Until then, the page tests the part that can work: a key revoked on openrouter.ai is refused, and the app signs out.

## First device attempt (13 December 2026)

The owner approved the sign-in on OpenRouter, but the app stayed signed out: the code never reached it. The likely cause is that the window passed through openrouter.ai, so iOS cut its link back to the app. The same-origin fake provider didn't hit this. The page now has a fallback:
- the return page shows the code, with a button to copy it;
- the user pastes it into the app.

The code can't be used on its own. It is single-use, expires in minutes, and needs the verifier held only by the app's worker.

Second attempt, the same day: still signed out, and no code was shown. A likely cause is that the return page did send the code by window message and then closed itself. The app then ignored the message because, after the trip through openrouter.ai, it no longer came from the window handle the app had opened. Now:
- the return page always shows the code and never closes itself;
- it sends the code both by window message and by broadcast;
- the app accepts a same-origin message from any window. The state check and PKCE in the worker are the guards; the window match was only an extra check.

Third attempt: the return page showed the code but, in the home-screen app, it covered the app with no way to close it. The Home Screen icon and the app switcher both returned to it. The owner had to close the app, which erases the verifier, so the pasted code was then invalid. Finding: **on iOS the sign-in window must close itself to return to the app.** The return page now sends the code, then closes itself after 0.8 s. The code stays on screen if closing isn't allowed.

## Smoke test

`node smoke.mjs` runs the page in Chromium, with OpenRouter's responses imitated by Playwright. It checks the page's own logic and its content security policy before the owner's run. It proves nothing about OpenRouter itself. Result, 13 December 2026: **8 of 8 checks passed:**

- sign-in;
- the limit and expiry requested;
- the signed-in checks;
- a revoked key refused;
- signed out after reload;
- no key in the report;
- no page errors or policy violations;
- the pasted-code fallback.

## Evidence record

| Field | Value |
|---|---|
| Proof | G1-9, PWA, real provider (the D-059 condition) |
| Approved by | Product owner, 13 December 2026 ("build the real OpenRouter test page"; D-060) |
| Device results | iPad home-screen app (Safari 27.2), 13 December 2026: see below |
| Classification | **Pass for every check the provider allows.** The app can't revoke its own key (a management key is needed). The user's revocation on openrouter.ai works, and the app handles it. Sign-out decided: the app forgets the key and links to openrouter.ai (D-061). G1-9 for the PWA: **Pass** |

### iPad, 13 December 2026 (fourth attempt)

| Check | Result |
|---|---|
| Sign-in in the home-screen app | **Pass.** The OpenRouter window covered the app. It came back, and the code arrived **by broadcast** (with `state` returned). Since the app's window handle isn't reliable there, the broadcast hand-off is the path that worked on iOS. |
| Calls to OpenRouter from Safari (CORS): key exchange, key settings, model list, chat | **Pass,** all four. That settles F6. |
| Exchange response | `key` and `user_id` only: no expiry or limit in it |
| The US$1 limit and the 1-hour expiry the app asked for | **Applied** (`limit` 1; `expires_at` one hour after sign-in) |
| Model list | 466 models, read without the key; a free model was chosen |
| One prompt | **The call worked** (HTTP 200; 15 tokens in, 16 out; cost US$0), but it was marked FAIL. The free model spent its 16-token cap on reasoning and returned no text, and the page counted "no text" as a failure. Corrected: a 200 with a choice now counts as a working call. |
| No key in any storage, the page, its address or history | **Pass** |
| A key revoked on openrouter.ai is refused | Done in the fifth attempt (below) |
| Close and reopen | Done in the fifth attempt (below) |

### iPad, 13 December 2026 (fifth attempt, 23:15 UTC)

The page was still the cached earlier version, so its prompt line still reads FAIL: no text, but 15 tokens in, 16 out, cost US$0, which is a working call.

| Check | Result |
|---|---|
| **Close and reopen** after the fourth attempt's sign-in | **Pass:** signed out, no key anywhere |
| Sign-in again | **Pass,** by broadcast with `state`. Limit US$1 and a 1-hour expiry were applied. CORS worked for every call |
| Leaving the app for Safari and back, about 30 to 40 s each, four times | **The app stayed signed in:** iOS kept it in memory |
| **Key revoked on openrouter.ai,** then checked from the app | **Pass:** OpenRouter refused it with HTTP 401, and the app dropped the key and signed out |
| No key in any storage, the page, its address or history | **Pass** |
