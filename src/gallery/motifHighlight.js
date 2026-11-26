// Glowing contour around the active motif, drawn as fat lines (Line2) just in
// front of the canvas. The contours come from cv.findContours on the motif's
// computed mask (src/vision/motifs.js).
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';

export class MotifHighlight {
  /**
   * @param painting  { canvasMesh, width, height } (an Artwork)
   * @param contours  per motif: list of polylines in normalised image coords
   */
  constructor(painting, contours) {
    this.group = new THREE.Group();
    this.group.position.z = 0.004;          // just in front of the canvas
    painting.canvasMesh.parent.add(this.group);
    this.material = new LineMaterial({
      color: 0xf2c46d, linewidth: 2.5, transparent: true, opacity: 0, depthTest: true, toneMapped: false,
    });
    const { width: w, height: h } = painting;
    this.lines = contours.map((polys) => {
      const g = new THREE.Group();
      for (const pts of polys) {
        const pos = [];
        for (const [x, y] of [...pts, pts[0]]) pos.push((x - 0.5) * w, (0.5 - y) * h, 0);
        const geo = new LineGeometry();
        geo.setPositions(pos);
        g.add(new Line2(geo, this.material));
      }
      g.visible = false;
      this.group.add(g);
      return g;
    });
    this.index = -1;
    this.opacity = 0;
  }

  show(i) {
    if (i === this.index) return;
    if (this.index >= 0) this.lines[this.index].visible = false;
    this.index = i;
    if (i >= 0) { this.lines[i].visible = true; this.opacity = 0; }
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => o.geometry?.dispose());
    this.material.dispose();
  }

  update(dt, renderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.material.resolution.copy(size);
    const target = this.index >= 0 ? 1 : 0;
    this.opacity += (target - this.opacity) * (1 - Math.pow(0.5, dt / 0.12));
    // gentle pulse so the outline reads as "interactive"
    this.material.opacity = this.opacity * (0.75 + 0.25 * Math.sin(performance.now() / 260));
  }
}
