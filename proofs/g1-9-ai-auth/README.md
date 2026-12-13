# G1-9: AI-provider sign-in from the PWA (EX-16)

**Proof code only, with a fake provider.** It isn't product code and decides nothing. The product owner started EX-16 on 13 December 2026 (D-058). This folder gathers evidence for the security design review that EX-16 requires (security spec §6.2), focused on its blocker: can the iPad and iPhone home-screen app sign in to an AI provider without keeping a secret in browser storage (C-116; engineering rules §8.5)?

No real account, key or network is used. The "provider" is a service worker on the page's own origin ([`sw.js`](sw.js)). It imitates the documented shape of a browser sign-in with PKCE that issues the user their own key (OpenRouter's published flow, below), and a chat endpoint that accepts it. Every key it issues is fake.

**Run it:**
- **Automated, in Chromium:** `node auto.mjs` uses the Playwright and Chromium already on the machine. Nothing is installed. It writes `evidence-chromium-<platform>.json`.
- **On the iPad and iPhone:** open the page from GitHub Pages and follow [Device run](#device-run).

## What the providers document (checked 13 December 2026)

| Provider | Can a web app sign the user in, with no key typed? | What the app gets | Calls from a browser | Sources |
|---|---|---|---|---|
| OpenRouter | **Yes:** OAuth with PKCE, with no client registration or secret | The user's own API key, billed to their OpenRouter credits. The app can ask for a spending `limit` and an `expiration` (1 hour to 1 year, or never); the user can change both, and the default is no limit and no expiry | Not stated. The docs show browser-side `fetch` calls, and they advise against keeping the key in `localStorage`, `sessionStorage`, IndexedDB or cookies | [OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth); [limits](https://openrouter.ai/docs/api-reference/limits) |
| Anthropic (Claude API) | **No** third-party OAuth is documented. Sign-in methods are Console Developer API keys, CLI sign-in, workload identity federation for servers, and App Attest, which serves **native** iOS and macOS apps with no key inside the app | A Developer API key or a short-lived workspace token | Allowed only with the `anthropic-dangerous-direct-browser-access` header. The docs say: "Call the Claude API from your own back end, not from code that runs in your users' browsers." Some organization settings block browser calls entirely | [Authentication](https://platform.claude.com/docs/en/manage-claude/authentication); [API overview](https://platform.claude.com/docs/en/api/overview) |
| OpenAI | **No** third-party OAuth for the API was found. Short-lived "client secrets" (10 s to 2 h, default 10 min) exist only for the Realtime API, and are minted with a full API key | A full API key, or a Realtime-only client secret minted by something that holds the full key | Not covered | [Realtime client secrets](https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create) |
| Google (Gemini API) | **Possibly:** Google OAuth works with the Gemini API, but the docs show only a Python and gcloud flow, not a browser one. A public app must pass Google's verification of its scopes. Ephemeral tokens exist only for the Live API, and are minted with an API key | A Google access token, or a Live-API-only ephemeral token | Not covered | [OAuth](https://aistudio.google.com/docs/oauth); [ephemeral tokens](https://aistudio.google.com/docs/live-api/ephemeral-tokens) |

No provider documents that a consumer chat subscription (such as Claude Pro or ChatGPT Plus) includes API access. That confirms O1: subscription access isn't assumed.

## The candidate mechanism tested here

These are **Proposed** for the design review and **not selected**:

1. **A credential worker** ([`cred-worker.mjs`](cred-worker.mjs)): a dedicated worker that holds the key in its own memory.
   - It runs the PKCE sign-in itself, so the page never sees the verifier or the key.
   - It attaches the key only to the provider's fixed chat address.
   - The page, the AI context and workflow nodes can only ask it to send a prompt; they get back the reply, with the key redacted.
2. **Memory only.** Nothing is written to any browser storage, so the key is gone when the app closes, reloads or is ended by iOS.
3. **A separate sign-in window.** The one-time code comes back by a message from that window only. If there is no window to answer to, it falls back to a same-origin broadcast.
4. **Sign-out revokes the key at the provider.** An expired or refused key is dropped, and the user is asked to sign in again.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-9 (EX-16), PWA part, with a fake provider |
| Date | 13 December 2026 |
| Approved by | Product owner, 13 December 2026 ("Start EX-16"; D-058) |
| Environment | Linux x64 container; Chromium 158.0.8127.88 headless (Playwright 1.63.0); Node v22.23.5 |
| Result | **18 of 18 checks passed,** in three repeated runs ([`evidence-chromium-linux.json`](evidence-chromium-linux.json)) |

| Check | Result |
|---|---|
| Sign-in through a separate window, with the code handed back by window message | Pass |
| The page uses the AI through the worker | Pass |
| No key anywhere the page can read, signed in, after reload and before sign-in. That covers `localStorage`, `sessionStorage`, cookies, Cache Storage, every IndexedDB database, the page HTML, the address, history, loaded addresses and window globals | Pass |
| A provider error that repeats the key comes back as `[redacted]` | Pass |
| A workflow HTTP Request node rendering `{{credentials.ai}}` gets nothing, and the other destination receives no key and no `Authorization` header | Pass |
| A code message from any window other than the sign-in window is ignored | Pass |
| A code returned with the wrong `state` is refused | Pass |
| After reload: signed out, with nothing left to recover | Pass |
| Sign-out revokes the key at the provider | Pass |
| **Fallback by broadcast:** sign-in completes. Another same-origin site (the stand-in for another GitHub Pages site of the account) hears the code but can't exchange it, because it has no verifier | Pass |
| A code older than its 10 minutes is refused | Pass |
| An expired key is dropped and sign-in is asked for again | Pass |

**The checks were tested:**
- The page copying the key into IndexedDB made the storage checks fail.
- Removing the redaction made the error check fail.
- Accepting a code from any same-origin window made the window check fail.

## Device runs, 13 December 2026

| Device | Mode | What the report shows | Status |
|---|---|---|---|
| iPad (Safari 27.2; iPadOS reports a Mac browser name by default) | Home-screen app | **The sign-in window opened and handed the code back by window message twice; both sign-ins succeeded** (12 s and 2 s including the user's tap). Sign-out revoked the key.<br>**All signed-in checks passed:**<br>• the AI worked through the credential worker;<br>• the key repeated in an error came back as `[redacted]`;<br>• a workflow node got nothing;<br>• no key was found in any storage, the page, its address or history.<br>With the app signed out, no key was found anywhere. | **Pass** for every page check |
| iPad, close and reopen | Home-screen app | The app was closed while signed in (last signed-in check at 15:35:57 UTC) and opened again (15:42:24). **It came back signed out, with no key anywhere.** | **Pass** |
| iPhone, close and reopen | Home-screen app | The app was closed while signed in (last signed-in check at 15:40:39 UTC) and opened again (15:42:59). **It came back signed out, with no key anywhere.** | **Pass** |
| iPhone (the browser reports iPhone OS 18_7, Safari 27.2) | Home-screen app | **The sign-in window handed the code back by window message; sign-in succeeded** (3 s including the user's tap).<br>**All signed-in checks passed:**<br>• the AI worked through the credential worker;<br>• the key came back `[redacted]` in errors;<br>• a workflow node got nothing;<br>• no key was found anywhere. | **Pass** for every signed-in page check. The close-and-reopen check isn't in the report |

Result: **the iPad and iPhone home-screen apps passed every page check, the close-and-reopen check passed on both, and F5 is answered:** the window hand-off works in both.

## Findings

| # | Finding | What it needs |
|---|---|---|
| F1 | **Only one provider documents a sign-in a PWA can use without the user handling a key: OpenRouter.** Anthropic, OpenAI and Google document no browser sign-in for third-party apps; Google's is unclear. With those providers, a PWA on its own would need the user to type a long-lived, full-power API key, which they advise against in a browser. | A product decision (below). |
| F2 | **An OpenRouter key outlives the app's memory, and the app can't revoke it** (13 December 2026: OpenRouter's key routes reject regular keys and accept only management keys; see [`../g1-9-openrouter`](../g1-9-openrouter/README.md)). It has no limit or expiry unless the user keeps the ones the app asks for, and the user can change them. Forgetting the key in the app doesn't revoke it. The docs don't say whether the key can revoke itself. | Ask for a short expiry and a limit, and revoke on sign-out. Confirm self-revocation in a real-provider run. |
| F3 | **Memory only means signing in again after every close.** iOS ends a home-screen app that is closed or left long in the background (G1-8), and the key goes with it. That is one sign-in tap plus Allow each time. | A product decision on whether that is acceptable. The alternative is the user's own runtime (option B). |
| F4 | **Script injected into NEXUS's own page could spend through the worker,** though it can't read the key. Another GitHub Pages site of the account can't reach the worker, because it's a separate page, but it can hear the broadcast fallback; PKCE made the code useless to it. | A strict content security policy, the spending limit and a short expiry. Prefer the window hand-off over the broadcast fallback. |
| F5 | **The window hand-off on iOS.** Whether a home-screen app can open the sign-in window and get the message back was the open device question. **It worked in the iPad home-screen app (13 December 2026).** **It worked in the iPhone home-screen app too.** | Nothing. |
| F6 | **Whether OpenRouter accepts calls from a browser (CORS) isn't documented.** Its response headers allow any origin for the model list, chat completions and key exchange (checked 13 December 2026). | **Settled (13 December 2026):** confirmed in Safari, in the iPad home-screen app, for all four calls ([`../g1-9-openrouter`](../g1-9-openrouter/README.md)). |

## Options for the PWA

**Decided (D-059, 13 December 2026): option A, with OpenRouter.** Before implementation, a real-provider test must confirm browser support and key revocation (F2, F6).

The browser-secret rule stays as it is in every option (engineering rules §8.5).

- **A. Provider sign-in with a browser flow, memory only** (the mechanism above). This works today only with providers that offer it (F1). Cost to the user: signing in again after every close (F3).
- **B. AI through the user's own runtime.** A Node worker on their computer or server holds the key in the operating system's secure storage, and the PWA reaches the AI through it (BYOI). A PWA with no runtime has no AI.
- **C. Type a provider API key each session, memory only.** This is technically possible with Anthropic and OpenAI, but it puts a long-lived full-power key into a browser, which those providers advise against. **Not recommended.**

## Classification

- **G1-9, PWA: Pass** (13 December 2026; Conditional Pass until the sign-out decision, D-061). The mechanism decided in D-059 passed every check with a fake provider:
  - in Chromium;
  - in the iPad and iPhone home-screen apps;
  - closing and reopening the app on the iPad and the iPhone.

  **Real-provider test, 13 December 2026, iPad** ([`../g1-9-openrouter`](../g1-9-openrouter/README.md)):
  - sign-in, browser calls (CORS), the US$1 limit and the 1-hour expiry, and no key in storage all passed;
  - a key revoked on openrouter.ai was refused, and the app signed out;
  - close and reopen left the app signed out.

  **Sign-out (D-061):** the app can't revoke its own key, so sign-out forgets it and links the user to delete it on openrouter.ai.

  The real-provider run was on the iPad. The iPhone ran the fake-provider checks only.
- **G1-9, macOS, Windows and servers: not started.** It needs the OS secure-storage design (security spec §6.2).
- **Not covered:**
  - the full design review: storage per platform, rotation, runtime access, backup and export exclusion, and the threat-model update;
  - how a real provider behaves;
  - any choice of supported providers.

## Device run

The page is at `https://rekase27.github.io/NEXUS-PROJECT/proofs/g1-9-ai-auth/` once this folder is on `main`. It uses only the fake provider.

1. In Safari, open the page, then **Add to Home Screen**.
2. Open it from the home screen.
3. Tap **Sign in**. In the fake provider window, tap **Allow**.
4. Note whether you come back to the app by yourself and the app says **Signed in**.
5. Tap **Run checks**.
6. Close the app completely, open it again, and tap **Run checks** once more.
7. Tap **Copy report** and send the report.
8. Repeat steps 3 to 7 in a normal Safari tab.
