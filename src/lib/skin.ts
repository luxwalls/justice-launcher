/** Draws a front view of a 64x64 Minecraft skin onto a canvas. */
export function drawSkinFront(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  slim: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const S = 10;
  canvas.width = 16 * S;
  canvas.height = 32 * S;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const part = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => {
    ctx.drawImage(img, sx, sy, sw, sh, dx * S, dy * S, sw * S, sh * S);
  };

  // Body, head, legs
  part(20, 20, 8, 12, 4, 8);
  part(8, 8, 8, 8, 4, 0);
  part(4, 20, 4, 12, 4, 20);
  part(20, 52, 4, 12, 8, 20);
  // Arms (classic 4 px wide, slim 3 px wide)
  const armW = slim ? 3 : 4;
  const armOff = slim ? 1 : 0;
  part(44, 20, armW, 12, armOff, 8);
  part(36, 52, armW, 12, 12, 8);

  // Hat / jacket overlay
  ctx.globalAlpha = 1;
  part(40, 8, 8, 8, 4, 0);
}

/** Draws the 8x8 face (with hat layer) of a 64x64 skin onto a square canvas. */
export function drawSkinFace(canvas: HTMLCanvasElement, img: HTMLImageElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = 64;
  canvas.height = 64;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 64, 64);
  ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
  ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
}

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image'));
    img.src = dataUrl;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read this file'));
    reader.readAsDataURL(file);
  });
}
