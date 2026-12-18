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
