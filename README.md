# Web 3D starter

One scene, built twice: in plain **Three.js** and in **React Three Fiber (R3F)**. Learn the fundamentals in the plain version, build demos in R3F, and use this repo to see how one maps to the other.

```bash
npm install
npm run dev
```

Then open http://localhost:5173 and pick a version. Both show a glTF model with studio lighting, a soft shadow, orbit controls, and click-to-pause.

## Layout

| Path | What it is |
| --- | --- |
| `src/shared/config.ts` | Settings both versions read (camera, lights, spin speed). Change one, compare both. |
| `src/vanilla/main.ts` | Plain Three.js. Every step numbered 1 to 10: renderer, scene, camera, lights, loop. |
| `src/r3f/App.tsx` | The same scene as React components. |
| `public/models/` | The Damaged Helmet sample model (Khronos, CC BY 4.0). |

## How R3F maps to Three.js

| Plain Three.js | React Three Fiber |
| --- | --- |
| `new WebGLRenderer()`, `new Scene()`, `new PerspectiveCamera()`, resize handler, `setAnimationLoop` | `<Canvas camera={{ ... }}>` |
| `new THREE.Mesh(geometry, material)` | `<mesh><planeGeometry args={[...]} /><shadowMaterial /></mesh>` |
| `obj.position.set(x, y, z)` | `position={[x, y, z]}` |
| `obj.rotation.x = a` | `rotation-x={a}` |
| `light.shadow.mapSize.set(1024, 1024)` | `shadow-mapSize={[1024, 1024]}` |
| `new GLTFLoader().load(url, cb)` | `useGLTF(url)` inside `<Suspense>` |
| Raycaster + pointer math in a click handler | `onClick={...}` on the object |
| Code inside the animation loop | `useFrame((state, delta) => { ... })` |
| Holding a variable that points at an object | `const ref = useRef()` + `ref={ref}` |
| Direct access to renderer / scene / camera | `useThree()` (see `RoomEnv` in `App.tsx`) |

Rule of thumb: R3F does not hide Three.js. Every JSX tag is a Three.js object, and you can always grab it with a ref and write plain Three.js code against it.

## First exercises

1. Change `spinSpeed` and `cameraPosition` in `config.ts`. Watch both pages.
2. Add a second object (a `TorusKnotGeometry` with `MeshStandardMaterial`, metalness 1, roughness 0.2) to **both** versions.
3. Swap the helmet for another glTF from [Poly Haven](https://polyhaven.com/models) or the [Khronos samples](https://github.com/KhronosGroup/glTF-Sample-Assets).
4. Make the helmet bob up and down with `Math.sin(time)` in the loop / `useFrame`.

## Notes

- Uses `WebGLRenderer` for a simple start. Stage 4 of the plan moves to `WebGPURenderer` and TSL.
- R3F prints a `THREE.Clock` deprecation warning in the console. It comes from inside R3F, not this code, and is harmless.

## Rummy 45

A playable Romanian tile rummy at `/rummy45/` (`npm run dev`, then open the page). 2D for now; 3D comes later.

- `src/rummy45/engine/` is pure TypeScript with no React or DOM: tiles, meld validation, game state and moves, and a greedy bot. `npm test` runs the Vitest suite, which includes bots playing 40 full rounds against each other.
- `src/rummy45/ui/` is the React table. It only reads game state and sends moves to the engine.
- House rules live in `RuleConfig` (`src/rummy45/engine/game.ts`): points to open (45 or 50), who may take the discard, close and trump bonuses, hand penalty. The deal screen exposes the main ones.
- The rack is a wooden board of slots (`src/rummy45/ui/rackLogic.ts`, pure and tested, plus `Rack.tsx` for the pointer-based drag and drop). Always 2 rows of 12 slots (24 slots for a hand of at most 15 tiles plus the gaps between groups); tile size scales fluidly with the screen width. Drag a tile anywhere, even while a bot is playing: dropping on another tile makes room, and dropping near a slot is enough. Neighbouring tiles form a group; tiles in a valid run or set get a green edge, and the Open / Meld button plays all of them straight from the rack. Tapping a tile selects it for Discard, Add and Swap joker.
- Taking the discard: by default anyone may take it, but must use it in a meld or add it to one that turn (otherwise Discard is refused). Undo steps back through your moves within a turn, down to the discard pick-up; the stock draw can't be undone. The game setup has Easy and Normal bots and the old take-discard options. Bots show what they did in a short banner and the played tiles pop in.
- To play on your phone over the LAN: `npm run dev -- --host`, then open the printed network address followed by `/rummy45/`.
- `?seed=123` on the page URL replays a specific deal.

Rules followed: 106 tiles with 2 jokers; the first player gets 15 tiles and the rest 14; open with at least 45 points including a run; a joker is worth what it replaces when you open and 50 afterwards; you can swap a real tile for a joker on the table once you have opened; you cannot close on the turn you open; the turned-up trump tile gives +50 if you meld its twin, and a trump of 1 or a joker doubles the round.
- Drag and drop everywhere: drag a rack tile onto the discard pile (discard), onto a table meld (add, or swap a joker), or onto the table (open, or meld the green-edged group it belongs to; select several tiles first to drag them together). Drag the stock or the top discard onto the rack to draw or take it; a tap still works. Zones light up green or red while you drag. On touch screens the tile floats above your finger so it stays visible; presses need ~9px of movement to become a drag, and the page doesn't scroll or show callouts during a drag. Vibration feedback works only where the browser supports it (not iOS Safari).
- There is no bottom button bar: Open appears on the table only when you can open; everything else is drag and drop (discard, meld, add, draw). A small Undo shows in the status row after a move.
- Scoring: choose One round, or play to 100 / 200 / 300 points. After each round a scoreboard shows every round and the totals; the first to the target with a clear lead wins (a tie at the top plays one more round). `?auto` in the URL makes you a bot too, to watch a whole game.
- Installable: `rummy45/` has a web manifest, icons and a service worker (registered in production builds). Served over https it can be added to the home screen, runs fullscreen and works offline after the first load. Plain http on a LAN won't register the service worker, but iOS still offers Add to Home Screen.

## Playing Rummy 45 online

Friends play over WebSockets against one authoritative server, with one room per game.

- `src/rummy45/online/room.ts` is the whole multiplayer logic with no networking (seats, host, tokens, bots, moves), fully tested. `engine/view.ts` (`maskFor`) is the privacy boundary: each player only receives their own hand; other hands and the stock are face-down placeholders and the shuffle seed is removed.
- `server/` is a Cloudflare Worker plus one Durable Object per room. It feeds messages into `Room`, persists the state to storage (so a room survives restarts) and broadcasts each player's masked view. Bots move via a Durable Object alarm.
- A seat is reclaimed after a refresh or a dropped connection with a secret token kept in `localStorage`.
- Locally: `cd server && npm install && npm run dev` (port 8787), then `npm run dev -- --host` in the root. "Play with friends online" appears on the deal screen. Phones on the LAN work because the page connects to the server on its own host.
- Deploying: `cd server && npx wrangler login && npm run deploy` prints a `https://rummy45-server.<you>.workers.dev` URL. In the GitHub repo add the Actions variable `RUMMY_SERVER` = `wss://rummy45-server.<you>.workers.dev`, then re-run the Pages workflow.

- Discard pile (default house rule, from Iulian): the whole pile is shown. Before you open you may take only the last discard; after opening you may take any tile except the first discarded, picking up every tile above it too. The tile you chose must go into a meld (or be added to one) that turn. Bots only ever take the last discard.
- Phones in landscape get their own fixed one-screen layout (bots in a slim top bar, piles left and melds right, rack sized by screen height, notch-safe edges); the installed app may rotate freely. The game in progress is saved in localStorage and restored on reload (a `?seed=` link always starts fresh). Table melds have no buttons: drag tiles onto them, or select tiles and tap a meld; Swap joker appears only when it applies.
- On landscape phones the rack has 14 slots per row (2 spare for gaps between groups) and smaller tiles; rotating the phone re-lays the rack without losing tiles.
