// Settings shared by both versions. Tweak these and compare.
// Units are "meters" by convention; angles are radians (Math.PI = 180 degrees).
export const config = {
  modelUrl: `${import.meta.env.BASE_URL}models/DamagedHelmet.glb`,
  cameraPosition: [0, 0.6, 3.2] as [number, number, number],
  fov: 45, // vertical field of view, in degrees
  background: '#101014',
  spinSpeed: 0.4, // radians per second around the Y (up) axis
  keyLight: { position: [3, 4, 2] as [number, number, number], intensity: 2 },
  floorY: -1.1,
  envIntensity: 1,
}
