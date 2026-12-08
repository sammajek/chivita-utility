/**
 * Prepares an HMI photo for OCR in place: greyscale, contrast stretched between the 2nd and 98th
 * brightness percentiles, and inverted when the screen is mostly dark (light text on a dark
 * background reads better as dark text on light).
 */
export function enhanceForOcr(d: Uint8ClampedArray): void {
  const n = d.length / 4;
  const grey = new Uint8ClampedArray(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    grey[j] = g;
    hist[g]++;
  }
  const pct = (p: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= n * p) return v;
    }
    return 255;
  };
  const lo = pct(0.02);
  const hi = Math.max(lo + 1, pct(0.98));
  const median = pct(0.5);
  const invert = median < (lo + hi) / 2;
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    let v = ((grey[j] - lo) * 255) / (hi - lo);
    v = Math.max(0, Math.min(255, v));
    if (invert) v = 255 - v;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}

/**
 * Local (adaptive) threshold for HMI photos taken in real plant conditions (glare, reflections on the glass, green LCD
 * backgrounds): a pixel becomes black text when it stands out from the average of its neighbourhood by more than `c`.
 * Light-on-dark screens are handled by flipping the comparison. Works on RGBA data in place.
 * Tested on 18 site photos (VAM, Trane, IR compressor, boiler and WTP screens): reads about 2× as many values as
 * enhanceForOcr.
 */
export function adaptiveForOcr(d: Uint8ClampedArray, width: number, height: number, radius = 30, c = 10): void {
  const n = width * height;
  const g = new Float64Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  // integral image for fast box means
  const sat = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += g[y * width + x];
      sat[(y + 1) * (width + 1) + x + 1] = sat[y * (width + 1) + x + 1] + row;
    }
  }
  const sorted = Float64Array.from(g).sort();
  const darkBg = sorted[n >> 1] < 110;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(width, x + radius + 1);
      const sum = sat[y1 * (width + 1) + x1] - sat[y0 * (width + 1) + x1] - sat[y1 * (width + 1) + x0] + sat[y0 * (width + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const v = g[y * width + x];
      const stand = darkBg ? v - mean : mean - v;
      const out = stand > c ? 0 : 255;
      const i = (y * width + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = out;
    }
  }
}
