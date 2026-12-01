/** Several different-looking samples for the gallery demos. */
export function sampleFiles(count: number): Promise<File[]> {
  return Promise.all(Array.from({ length: count }, (_, i) => sampleFile(i)));
}

/**
 * Paint a still life so there's something to try without a file of your own.
 * `variant` > 0 re-tints the scene and changes the name, for multi-file demos.
 */
export async function sampleFile(variant = 0): Promise<File> {
  const c = document.createElement('canvas');
  c.width = 2016;
  c.height = 1260;
  const g = c.getContext('2d')!;
  const W = c.width, H = c.height;
  const wall = g.createLinearGradient(0, 0, W, H);
  wall.addColorStop(0, '#e8dccb');
  wall.addColorStop(1, '#c9b49a');
  g.fillStyle = wall;
  g.fillRect(0, 0, W, H);
  const floor = g.createLinearGradient(0, H * 0.72, 0, H);
  floor.addColorStop(0, '#d2bea4');
  floor.addColorStop(1, '#b89f83');
  g.fillStyle = floor;
  g.fillRect(0, H * 0.72, W, H * 0.28);
  // shadow
  g.fillStyle = 'rgba(80,50,30,.18)';
  g.beginPath();
  g.ellipse(W * 0.47, H * 0.86, W * 0.2, H * 0.04, 0, 0, Math.PI * 2);
  g.fill();
  // cube
  const cx = W * 0.27, cy = H * 0.5, cw = W * 0.2, ch = H * 0.36;
  g.fillStyle = '#f2ede4';
  g.fillRect(cx, cy, cw, ch);
  g.fillStyle = '#ddd5c8';
  g.beginPath();
  g.moveTo(cx + cw, cy);
  g.lineTo(cx + cw + W * 0.03, cy - H * 0.03);
  g.lineTo(cx + cw + W * 0.03, cy + ch - H * 0.03);
  g.lineTo(cx + cw, cy + ch);
  g.fill();
  g.fillStyle = '#fbf8f2';
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + W * 0.03, cy - H * 0.03);
  g.lineTo(cx + cw + W * 0.03, cy - H * 0.03);
  g.lineTo(cx + cw, cy);
  g.fill();
  // vase
  const vx = cx + cw / 2 + W * 0.01, vy = cy - H * 0.17;
  const vg = g.createRadialGradient(vx - 60, vy - 40, 20, vx, vy, 220);
  vg.addColorStop(0, '#e07a4f');
  vg.addColorStop(1, '#8f3d22');
  g.fillStyle = vg;
  g.beginPath();
  g.ellipse(vx, vy, 125, 150, 0, 0, Math.PI * 2);
  g.fill();
  g.fillRect(vx - 38, vy - 230, 76, 110);
  g.strokeStyle = '#3c3026';
  g.lineWidth = 5;
  for (const dx of [-70, 10, 80]) {
    g.beginPath();
    g.moveTo(vx, vy - 220);
    g.quadraticCurveTo(vx + dx * 0.5, vy - 330, vx + dx * 1.6, vy - 430);
    g.stroke();
  }
  // sphere
  const sx = W * 0.66, sy = H * 0.76;
  const sg = g.createRadialGradient(sx - 40, sy - 50, 10, sx, sy, 130);
  sg.addColorStop(0, '#4f6b62');
  sg.addColorStop(1, '#14211d');
  g.fillStyle = sg;
  g.beginPath();
  g.arc(sx, sy, 110, 0, Math.PI * 2);
  g.fill();
  if (variant > 0) {
    // Re-tint: keep the shading, change the hue.
    g.globalCompositeOperation = 'color';
    g.globalAlpha = 0.55;
    g.fillStyle = `hsl(${(variant * 67) % 360} 60% 50%)`;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
  const name = variant > 0 ? `studio-shoot-${String(4 + variant).padStart(2, '0')}.jpg` : 'studio-shoot-04.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}
