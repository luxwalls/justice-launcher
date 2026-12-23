/** Helpers to draw 64x64 Minecraft skins and 64x32 capes on small canvases. */

const S = 10;

/** Draws a front view of a 64x64 Minecraft skin onto a canvas. */
export function drawSkinFront(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  slim: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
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

/**
 * Draws the back view of a skin. When a cape image is given, the cape is
 * drawn over the back, like it hangs in game.
 */
export function drawSkinBack(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  slim: boolean,
  capeImg?: HTMLImageElement | null,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = 16 * S;
  canvas.height = 32 * S;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const part = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => {
    ctx.drawImage(img, sx, sy, sw, sh, dx * S, dy * S, sw * S, sh * S);
  };

  const armW = slim ? 3 : 4;
  const armOff = slim ? 1 : 0;
  const leftX = slim ? 13 : 12;

  // Back faces: head, body, arms, legs
  part(24, 8, 8, 8, 4, 0);
  part(32, 20, 8, 12, 4, 8);
  part(52, 20, armW, 12, armOff, 8);
  part(44, 52, armW, 12, leftX, 8);
  part(12, 20, 4, 12, 4, 20);
  part(28, 52, 4, 12, 8, 20);

  if (capeImg) {
    // Cape texture: 10x16 area at (0, 0). Hangs from the shoulders.
    ctx.drawImage(capeImg, 0, 0, 10, 16, 3 * S, 8 * S, 10 * S, 16 * S);
  }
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

/** Draws the cape face (10x16 at 0,0 of a 64x32 cape texture) on a canvas. */
export function drawCape(canvas: HTMLCanvasElement, img: HTMLImageElement, scale = 6): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = 10 * scale;
  canvas.height = 16 * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, 10, 16, 0, 0, 10 * scale, 16 * scale);
}

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image'));
    img.src = dataUrl;
  });
}

export function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load this image'));
    img.src = url;
  });
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read this file'));
    reader.readAsDataURL(file);
  });
}

export async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load the image');
  return readFileAsDataUrl(await res.blob());
}
