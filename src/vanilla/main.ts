import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { config } from '../shared/config'
import '../style.css'

// 1. Renderer: draws into a <canvas>. R3F's <Canvas> creates this for you.
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.shadowMap.enabled = true
document.body.appendChild(renderer.domElement)

// 2. Scene: the root of everything you draw.
const scene = new THREE.Scene()
scene.background = new THREE.Color(config.background)

// 3. Camera: where we look from.
const camera = new THREE.PerspectiveCamera(config.fov, window.innerWidth / window.innerHeight, 0.1, 100)
camera.position.set(...config.cameraPosition)

// 4. Lighting: an environment map gives soft "studio" reflections; a directional light casts shadows.
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = config.envIntensity

const keyLight = new THREE.DirectionalLight('#ffffff', config.keyLight.intensity)
keyLight.position.set(...config.keyLight.position)
keyLight.castShadow = true
keyLight.shadow.mapSize.set(1024, 1024)
scene.add(keyLight)

// 5. A floor that only shows shadows.
const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.35 }))
floor.rotation.x = -Math.PI / 2 // planes start upright; lay it flat
floor.position.y = config.floorY
floor.receiveShadow = true
scene.add(floor)

// 6. The model. Loading is async; we add it to the scene when it arrives.
let model: THREE.Object3D | undefined
let spinning = true
new GLTFLoader().load(config.modelUrl, (gltf) => {
  model = gltf.scene
  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.castShadow = true
  })
  scene.add(model)
})

// 7. Controls: drag to orbit around the target.
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true

// 8. Clicking: cast a ray from the camera through the mouse and see what it hits.
//    In R3F this is just onClick={...} on the mesh.
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
renderer.domElement.addEventListener('click', (event) => {
  if (!model) return
  pointer.set((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1)
  raycaster.setFromCamera(pointer, camera)
  if (raycaster.intersectObject(model, true).length > 0) spinning = !spinning
})

// 9. Resize: keep the aspect ratio right. R3F does this for you.
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

// 10. Render loop: runs every frame. In R3F, per-frame code goes in useFrame().
const timer = new THREE.Timer()
renderer.setAnimationLoop((time) => {
  timer.update(time)
  const delta = timer.getDelta() // seconds since last frame, so speed doesn't depend on frame rate
  if (model && spinning) model.rotation.y += config.spinSpeed * delta
  controls.update()
  renderer.render(scene, camera)
})
