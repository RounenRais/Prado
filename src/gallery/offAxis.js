// Off-axis (asymmetric frustum) projection: the "screen as a window" effect.
//
// A virtual screen rectangle is fixed in front of the base camera pose. When
// the viewer's head moves, the eye moves but the frustum still passes exactly
// through the screen's edges, so the scene behind the screen shifts with
// correct motion parallax (Kooima, "Generalized Perspective Projection").
// For our case the screen is axis-aligned with the base camera (the base
// camera looks straight at a vertical wall, any yaw), which reduces the
// general formula to the bounds below.
import * as THREE from 'three';

/**
 * Frustum bounds at the near plane for an eye at (ex, ey, ez) in the base
 * camera's local frame (screen centred at (0, 0, -screenDist), half-size hw × hh).
 * Pure function.
 */
export function offAxisBounds(eye, hw, hh, screenDist, near) {
  const dist = screenDist + eye.z;        // eye-to-screen-plane distance
  const k = near / dist;
  return {
    left: (-hw - eye.x) * k,
    right: (hw - eye.x) * k,
    bottom: (-hh - eye.y) * k,
    top: (hh - eye.y) * k,
  };
}

export class OffAxisCamera {
  /**
   * @param camera     the scene's PerspectiveCamera
   * @param screenDist virtual eye-to-screen distance in metres (≈ how far you sit)
   */
  constructor(camera, { screenDist = 0.6 } = {}) {
    this.camera = camera;
    this.screenDist = screenDist;
    this.active = false;
    this.eye = new THREE.Vector3();
  }

  /**
   * Apply for this frame.
   * @param basePos   camera position of the base (calibrated) pose
   * @param yaw       base yaw = the focused artwork's wall yaw (camera looks along -normal)
   * @param eye       eye offset in metres in the camera's local frame
   */
  apply(basePos, yaw, eye) {
    const cam = this.camera;
    const vfov = THREE.MathUtils.degToRad(cam.fov);
    const hh = Math.tan(vfov / 2) * this.screenDist;
    const hw = hh * cam.aspect;
    this.eye.copy(eye);
    const b = offAxisBounds(eye, hw, hh, this.screenDist, cam.near);
    cam.projectionMatrix.makePerspective(b.left, b.right, b.top, b.bottom, cam.near, cam.far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const offset = new THREE.Vector3(eye.x, eye.y, eye.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    cam.position.copy(basePos).add(offset);
    cam.rotation.set(0, yaw, 0, 'YXZ');
    this.active = true;
  }

  /** Back to the ordinary symmetric projection. */
  release() {
    if (!this.active) return;
    this.active = false;
    this.camera.updateProjectionMatrix();
  }
}
