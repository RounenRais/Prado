// The painting, its gilded frame and the wall label.
// Real size: approx. 318 cm (h) × 276 cm (w) — the texture is used at its true aspect ratio.
import * as THREE from 'three';
import { ROOM } from './room.js';
import { gildingBump, labelTexture } from './proceduralTextures.js';

export const PAINTING = {
  HEIGHT: 3.18,
  WIDTH: 2.76,
  CENTER_Y: 2.42,   // bottom edge ~0.83 m above the floor
};

/** Builds the painting group. Returns { group, canvasMesh, center, normal }. */
export function buildPainting(scene, texture) {
  const group = new THREE.Group();
  group.name = 'painting';
  group.position.set(0, PAINTING.CENTER_Y, -ROOM.DEPTH / 2 + 0.06);

  // Fit the plane to the image's own aspect ratio (height fixed to 3.18 m) so
  // the picture is never stretched, then report the real ratio for checking.
  const img = texture.image;
  const aspect = img.width / img.height;
  const h = PAINTING.HEIGHT, w = h * aspect;
  PAINTING.WIDTH = w;

  const canvasMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0, envMapIntensity: 0 }),
  );
  canvasMesh.name = 'paintingCanvas';
  canvasMesh.receiveShadow = true;
  group.add(canvasMesh);

  // Stretcher depth behind the canvas (visible from oblique angles).
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.9 }),
  );
  back.position.z = -0.026;
  group.add(back);

  group.add(buildFrame(w, h));
  scene.add(group);

  const label = buildLabel();
  label.position.set(w / 2 + 0.75, 1.45 - PAINTING.CENTER_Y, 0);
  group.add(label);

  return {
    group,
    canvasMesh,
    width: w,
    height: h,
    center: group.getWorldPosition(new THREE.Vector3()),
    normal: new THREE.Vector3(0, 0, 1),
  };
}

/**
 * A gilded frame: an outer moulding (rectangle with a rectangular hole,
 * extruded with a rounded bevel) plus a thin darker inner slip.
 */
function buildFrame(w, h) {
  const frame = new THREE.Group();
  const bump = gildingBump();
  const gold = new THREE.MeshStandardMaterial({
    color: 0x9c7a3c, metalness: 0.9, roughness: 0.42, bumpMap: bump, bumpScale: 0.06,
  });
  const slipGold = new THREE.MeshStandardMaterial({ color: 0x6e5428, metalness: 0.7, roughness: 0.5 });

  const ring = (iw, ih, border, depth, bevel, mat) => {
    const ow = iw + 2 * border, oh = ih + 2 * border;
    const shape = new THREE.Shape();
    shape.moveTo(-ow / 2, -oh / 2); shape.lineTo(ow / 2, -oh / 2);
    shape.lineTo(ow / 2, oh / 2); shape.lineTo(-ow / 2, oh / 2); shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-iw / 2, -ih / 2); hole.lineTo(-iw / 2, ih / 2);
    hole.lineTo(iw / 2, ih / 2); hole.lineTo(iw / 2, -ih / 2); hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 4, curveSegments: 4,
    });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };

  const slip = ring(w - 0.004, h - 0.004, 0.035, 0.02, 0.006, slipGold);
  slip.position.z = -0.01;
  frame.add(slip);
  const outer = ring(w + 0.07, h + 0.07, 0.2, 0.07, 0.025, gold);
  outer.position.z = -0.03;
  frame.add(outer);
  const lip = ring(w + 0.47, h + 0.47, 0.035, 0.035, 0.012, gold);
  lip.position.z = -0.03;
  frame.add(lip);
  frame.name = 'frame';
  return frame;
}

/** Wall label next to the painting. Facts: Prado catalogue P001174. */
function buildLabel() {
  const tex = labelTexture([
    { text: 'Diego Velázquez (1599–1660)', font: '600 54px Georgia, serif', gap: 80 },
    { text: 'Las Meninas', font: 'italic 76px Georgia, serif', gap: 64 },
    { text: 'La familia de Felipe IV', font: '40px Georgia, serif', gap: 70 },
    { text: '1656 · Óleo sobre lienzo · 318 × 276 cm', font: '36px Georgia, serif', gap: 56 }, // VERIFY: Prado lists 320.5 × 281.5 cm incl. later additions; 318 × 276 is the commonly cited figure
    { text: 'Museo Nacional del Prado, P001174', font: '32px Georgia, serif', color: '#6b5f55' },
  ]);
  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.21, 0.01),
    [null, null, null, null, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), null]
      .map((m) => m || new THREE.MeshStandardMaterial({ color: 0xd8d0c0 })),
  );
  plaque.name = 'label';
  return plaque;
}
