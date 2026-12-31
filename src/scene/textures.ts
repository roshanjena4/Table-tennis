import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

export function canvasTexture(
  w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true,
): Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas is not available');
  draw(g, w, h);
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Tileable fine grain, used as a roughness/bump source. */
export function grainTexture(size: number, base: number, amount: number, repeat: number): Texture {
  const t = canvasTexture(size, size, (g) => {
    const img = g.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = base + (Math.random() - 0.5) * amount;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}
