import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { PMREMGenerator, type Group } from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { config } from '../shared/config'

// Each JSX tag below creates the matching THREE object:
//   <directionalLight /> -> new THREE.DirectionalLight()
//   <mesh>               -> new THREE.Mesh()
// Props set properties: position={[x, y, z]} -> obj.position.set(x, y, z)
// Dashed props reach nested ones: shadow-mapSize -> obj.shadow.mapSize

export function App() {
  return (
    // <Canvas> = renderer + scene + camera + render loop + resize handling.
    <Canvas shadows="percentage" camera={{ position: config.cameraPosition, fov: config.fov }}>
      <color attach="background" args={[config.background]} />

      {/* Same studio lighting as the plain version (see RoomEnv below). */}
      <RoomEnv />

      <directionalLight
        position={config.keyLight.position}
        intensity={config.keyLight.intensity}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />

      <mesh rotation-x={-Math.PI / 2} position-y={config.floorY} receiveShadow>
        <planeGeometry args={[10, 10]} />
        <shadowMaterial opacity={0.35} />
      </mesh>

      {/* Suspense waits for the model to load, like the GLTFLoader callback. */}
      <Suspense fallback={null}>
        <Helmet />
      </Suspense>

      <OrbitControls enableDamping />
    </Canvas>
  )
}

function Helmet() {
  const { scene } = useGLTF(config.modelUrl)
  // A ref gives you the real THREE.Group, so you can change it imperatively.
  const ref = useRef<Group>(null)
  const [spinning, setSpinning] = useState(true)

  // useFrame = your code inside the render loop. delta = seconds since last frame.
  useFrame((_, delta) => {
    if (ref.current && spinning) ref.current.rotation.y += config.spinSpeed * delta
  })

  scene.traverse((obj) => {
    if ('isMesh' in obj) obj.castShadow = true
  })

  // onClick does the raycasting for you.
  return (
    <primitive
      ref={ref}
      object={scene}
      onClick={(e: { stopPropagation: () => void }) => {
        e.stopPropagation()
        setSpinning((s) => !s)
      }}
    />
  )
}

// Escape hatch: any plain Three.js code can run inside a component via useThree().
// Here we reuse three's built-in RoomEnvironment so both versions light the model the same way.
function RoomEnv() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl)
    const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = texture
    scene.environmentIntensity = config.envIntensity
    return () => {
      texture.dispose()
      pmrem.dispose()
    }
  }, [gl, scene])
  return null
}

useGLTF.preload(config.modelUrl)
