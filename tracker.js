function findPlayer({ data, width, height }) {
  const yellow = new Uint8Array(width * height);
  for (let index = 0; index < yellow.length; index++) {
    const [red, green, blue] = data.subarray(index * 4, index * 4 + 3);
    if (red >= 195 && green >= 175 && blue <= 125 && green >= red * 0.82) yellow[index] = 1;
  }

  const candidates = [];
  for (let index = 0; index < yellow.length; index++) {
    if (!yellow[index]) continue;
    const queue = [index];
    yellow[index] = 0;
    let sumX = 0, sumY = 0;
    let left = width, right = 0, top = height, bottom = 0;
    for (const pixel of queue) {
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      sumX += x;
      sumY += y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const neighbors = [x > 0 ? pixel - 1 : -1, x + 1 < width ? pixel + 1 : -1, pixel - width, pixel + width];
      for (const neighbor of neighbors) {
        if (!yellow[neighbor]) continue;
        yellow[neighbor] = 0;
        queue.push(neighbor);
      }
    }
    const spanX = right - left + 1;
    const spanY = bottom - top + 1;
    const aspect = spanX / spanY;
    const fill = queue.length / (spanX * spanY);
    if (spanX >= 5 && spanX <= 32 && aspect >= 0.72 && aspect <= 1.38 && fill >= 0.55) {
      candidates.push({ x: sumX / queue.length, y: sumY / queue.length });
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}


