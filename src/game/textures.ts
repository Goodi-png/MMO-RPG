import * as THREE from 'three';

function hash2d(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export function createStoneFlagstoneTextures(maxAnisotropy: number) {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  // Base warm slate stone
  ctx.fillStyle = '#333b48';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  for (let row = 0; row < tiles; row++) {
    for (let col = 0; col < tiles; col++) {
      const offset = row % 2 === 0 ? 0 : step * 0.5;
      const x = (col * step + offset) % size;
      const y = row * step;
      const shade = 48 + ((row * 7 + col * 13) % 18);
      ctx.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 18})`;
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      if (x + step > size) {
        const overflow = x + step - size;
        if (overflow > 4) {
          ctx.fillRect(0, y + 2, overflow - 2, step - 4);
        }
      }

      const bShade = 150 + ((row * 11 + col * 5) % 45);
      bctx.fillStyle = `rgb(${bShade}, ${bShade}, ${bShade})`;
      bctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      if (x + step > size) {
        const overflow = x + step - size;
        if (overflow > 4) {
          bctx.fillRect(0, y + 2, overflow - 2, step - 4);
        }
      }
    }
  }

  // Natural organic mineral speckles (hash-distributed, no diagonal lattice lines)
  for (let i = 0; i < 900; i++) {
    const px = hash2d(i * 2 + 1) % size;
    const py = hash2d(i * 2 + 2) % size;
    const alpha = (i % 4) * 0.025 + 0.035;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(8,12,18,${alpha})`;
    ctx.fillRect(px, py, 2, 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(18, 18);
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(18, 18);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

export function createGrassTerrainTexture(maxAnisotropy: number) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#22332a';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1600; i++) {
    const x = hash2d(i * 3 + 7) % size;
    const y = hash2d(i * 3 + 11) % size;
    const g = 46 + (i % 24);
    ctx.fillStyle = i % 3 === 0 ? `rgb(30, ${g}, 42)` : `rgb(40, ${g + 8}, 38)`;
    ctx.fillRect(x, y, 3, 2);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(28, 28);
  map.anisotropy = maxAnisotropy;
  return map;
}

export function createRadialShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 9, 14, 0.72)');
  grad.addColorStop(0.6, 'rgba(6, 9, 14, 0.25)');
  grad.addColorStop(1, 'rgba(6, 9, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
