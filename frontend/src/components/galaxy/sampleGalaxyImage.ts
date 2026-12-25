/**
 * Generates a procedural Hubble-style spiral galaxy image on an offscreen canvas
 * as the default sample for the Image-to-Galaxy Quantizer.
 */
export function generateSampleGalaxyImage(): string {
  const c = document.createElement('canvas');
  c.width = 500;
  c.height = 500;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, 500, 500);

  for (let i = 0; i < 200; i++) {
    const sx = Math.random() * 500;
    const sy = Math.random() * 500;
    const sr = Math.random() * 1.2;
    ctx.fillStyle = Math.random() > 0.8 ? '#93c5fd' : '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  const haloGrad = ctx.createRadialGradient(250, 250, 20, 250, 250, 220);
  haloGrad.addColorStop(0, 'rgba(253, 230, 138, 0.85)');
  haloGrad.addColorStop(0.25, 'rgba(147, 197, 253, 0.45)');
  haloGrad.addColorStop(0.65, 'rgba(59, 130, 246, 0.18)');
  haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(250, 250, 220, 0, Math.PI * 2);
  ctx.fill();

  for (let arm = 0; arm < 2; arm++) {
    const armOffset = arm * Math.PI;
    for (let t = 0.1; t < 3.2; t += 0.015) {
      const r = 25 + Math.pow(t, 1.45) * 45;
      const angle = t * 1.35 + armOffset;
      const x = 250 + r * Math.cos(angle);
      const y = 250 + r * Math.sin(angle);

      const pointGrad = ctx.createRadialGradient(x, y, 0, x, y, 16 + t * 4);
      pointGrad.addColorStop(
        0,
        t < 1.2 ? 'rgba(254, 243, 199, 0.65)' : 'rgba(56, 189, 248, 0.55)'
      );
      pointGrad.addColorStop(0.5, 'rgba(96, 165, 250, 0.25)');
      pointGrad.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.fillStyle = pointGrad;
      ctx.beginPath();
      ctx.arc(x, y, 16 + t * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const coreGrad = ctx.createRadialGradient(250, 250, 0, 250, 250, 45);
  coreGrad.addColorStop(0, '#ffffff');
  coreGrad.addColorStop(0.35, '#fef08a');
  coreGrad.addColorStop(0.7, '#f59e0b');
  coreGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(250, 250, 45, 0, Math.PI * 2);
  ctx.fill();

  return c.toDataURL('image/png');
}
