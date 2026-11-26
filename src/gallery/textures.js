// Texture helpers shared by every artwork.
import * as THREE from 'three';

export function loadTexture(url) {
  return new Promise((resolve, reject) => new THREE.TextureLoader().load(url, resolve, undefined,
    () => reject(new Error(`missing ${url}`))));
}

/** Wrap an image/canvas as a texture. kind: 'color' | 'data' | 'labels'. */
export function makeTexture(image, renderer, kind = 'color') {
  const tex = image instanceof HTMLCanvasElement ? new THREE.CanvasTexture(image) : new THREE.Texture(image);
  tex.needsUpdate = true;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (kind === 'color') tex.colorSpace = THREE.SRGBColorSpace;
  if (kind === 'labels') {
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
  }
  return tex;
}
