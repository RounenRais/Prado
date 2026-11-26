// Artwork registry (assets/artworks.json) and the small amount of pure
// geometry every wall-mounted artwork shares. Works in the browser and in Node.

export const REGISTRY_URL = '/assets/artworks.json';

/** URL (browser) / repo-relative path (Node) of a file inside an artwork's folder. */
export const artworkPath = (id, file = '') => `assets/artworks/${id}/${file}`;
export const artworkUrl = (id, file = '') => `/${artworkPath(id, file)}`;

export async function loadRegistry(url = REGISTRY_URL) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`missing ${url}`);
  return (await res.json()).artworks;
}

/**
 * Outward wall normal for a canvas rotated by `yaw` about +y (yaw 0 faces +z).
 * A camera with the same yaw looks straight at the canvas (three.js cameras
 * look down their local -z). Pure function.
 */
export function wallNormal(yaw) {
  return { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
}

/**
 * Express a world point in the artwork's frame: `along` = distance in front of
 * the canvas plane, `lateral` = offset to the canvas' right. Pure function.
 */
export function toWallFrame(point, center, yaw) {
  const n = wallNormal(yaw);
  const dx = point.x - center.x, dz = point.z - center.z;
  return {
    along: dx * n.x + dz * n.z,
    lateral: dx * n.z - dz * n.x, // right vector = (cos yaw, 0, -sin yaw)
  };
}

/**
 * Viewing distance that frames a canvas of height h (plus its frame: ×1.42)
 * in a camera with vertical field of view `fovDeg`. Pure function.
 */
export function focusDistance(h, fovDeg, frameFactor = 1.42) {
  return (h * frameFactor) / 2 / Math.tan((fovDeg * Math.PI) / 180 / 2);
}

/** Smallest signed difference between two angles (radians). */
export function angleDelta(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
