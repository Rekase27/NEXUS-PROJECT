# ADR-0002: Shared engine in a headless Node worker; engine-first build order

- **Status:** Accepted
- **Date:** 2026-12-07
- **Decided by:** Product owner, on the lead engineer's recommendation
- **Related:** Decision log D-004 to D-009; Cross-Platform Consistency Review risks K-1, K-2, K-4, K-7 and decisions P1-1, P1-2, P1-3, P1-5, P1-7, P1-9

## Context

The approved architecture shares one TypeScript workflow engine across platforms (D-005, D-006) and makes the desktop the preferred persistent execution host (D-007). The consistency review found that a TypeScript engine running inside a Tauri app window stops when the window closes, so it can't be a persistent worker (K-1). A PWA is also limited by browser CORS rules for HTTP, AI and MCP calls (K-2).

The product owner does not currently own a desktop or laptop computer. All development happens from an iPad and GitHub Codespaces.

## Decision

### 1. One shared engine implementation (P1-7)

- `packages/engine` is a single platform-neutral TypeScript implementation used by every runtime.
- It must not import Node-only, browser-only or Tauri APIs. Platform capabilities such as storage, files, network, timers and credentials reach it only through adapter interfaces.
- Shared workflow fixtures must give the same results in every runtime that supports their capabilities.

### 2. The headless Node worker is the persistent runtime (P1-2)

- `apps/worker` is a headless Node.js process that hosts the engine, with SQLite storage and a command-line interface.
- **Desktop:** when a desktop app is built, Tauri launches and supervises this worker as a sidecar process. The engine never runs inside the Tauri window for persistent work.
- **VPS:** the optional VPS runs the same worker. There is no second engine implementation.
- **Development:** the worker runs in Codespaces for development and testing only. Codespaces stops idle machines, so it is not a production execution host.
- Before the desktop app is built, a proof must confirm that a Tauri sidecar worker can run on the chosen desktop OS and recover after a restart.

### 3. The PWA runs the engine in the foreground only

- The PWA hosts the same engine in the browser for workflows the user starts while the app is open.
- The PWA is subject to CORS, browser storage eviction and Safari's lack of background execution. It must report clearly when a workflow needs capabilities it doesn't have.
- The capability vocabulary must tell browser-restricted network access (`network.outbound.browser`) apart from unrestricted access (`network.outbound`).

### 4. MVP platform scope and node behaviour (P1-3)

| MVP node | Node worker | PWA |
|---|---|---|
| Manual Trigger | Supported | Supported |
| HTTP Request | Supported | Only for services that allow browser requests (CORS) |
| Condition | Supported | Supported |
| Transform/JSON | Supported | Supported |
| Save File | Writes to an approved local folder | Offers the file as a download |

The node list itself is still subject to PRD approval (ARCH §8 Phase 3).

### 5. No cross-device control in the MVP (P1-5)

- The iPad PWA does not connect to or control a worker on another device in the MVP.
- Each runtime owns and runs only its own jobs, as decision log constraint 6 requires.
- A secure PWA-to-worker connection is a later design topic.

### 6. Build order

1. **Engine and Node worker:** workflow schema, engine and the MVP nodes, run from the worker's command-line interface. Fully developed and tested in Codespaces.
2. **PWA:** workflow editor, execution history and foreground execution. Hosted on GitHub Pages (ADR-0003) and tested on the owner's iPad.
3. **Then, in an order to be decided:**
   - **Optional VPS deployment of the worker.** This is the only way the owner can get always-on, scheduled or webhook execution without a computer.
   - **Desktop app (Tauri shell with the worker sidecar).** Deferred until a desktop or laptop is available to test on.

### 7. Supported platforms to start (P1-1, P1-9)

- **Mobile:** Safari on iPadOS and iOS 17 or later, as an installed home-screen web app. To be re-checked when browser support is verified in Phase 0.
- **Desktop OS target:** undecided. No desktop is available, so the choice is deferred until desktop work is scheduled.

## Consequences

- K-1 and K-2 are resolved for persistent execution: the worker is a normal Node process, so window lifecycle and CORS don't apply. K-2 still applies to the PWA's foreground execution.
- K-7 becomes easier: the worker uses SQLite directly, without going through Tauri. The IndexedDB adapter still needs its own transaction rules.
- **D-007 is unchanged as product direction.** For users with a computer, the desktop is the preferred local persistent host. For the current owner, who has no computer, persistent execution needs the optional VPS. D-009 still holds for the product: the VPS is not required for local, foreground use.
- The desktop OS choice, desktop signing and desktop distribution leave the Phase 1 blocker list.
