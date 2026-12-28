// ============================================================================
// 把一张图片按照 react-easy-crop 给出的裁剪区域，裁成圆形头像，
// 输出为 base64 PNG data URL（带透明背景，四角透明、中间圆形）。
// ============================================================================

export interface PixelCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener('load', () => resolve(img));
    img.addEventListener('error', (e) => reject(e));
    img.setAttribute('crossOrigin', 'anonymous');
    img.src = src;
  });
}

export async function cropImageToCircle(
  imageSrc: string,
  cropPixels: PixelCrop,
  outputSize = 256
): Promise<string> {
  const image = await loadImage(imageSrc);
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('cropImageToCircle: 无法获取 canvas 2d 上下文');

  // 先裁出目标矩形区域，再整体画到 outputSize x outputSize 的画布上
  ctx.save();
  ctx.beginPath();
  ctx.arc(outputSize / 2, outputSize / 2, outputSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  ctx.drawImage(
    image,
    cropPixels.x,
    cropPixels.y,
    cropPixels.width,
    cropPixels.height,
    0,
    0,
    outputSize,
    outputSize
  );
  ctx.restore();

  return canvas.toDataURL('image/png');
}

/**
 * 批量导入头像时用：不弹裁剪框，直接取图片中间的最大正方形区域，裁成圆形头像。
 * 适合"文件名匹配批量上传"这种一次处理很多张图、没法逐张手动调裁剪框的场景。
 */
export async function autoCropToCircleCenterSquare(imageSrc: string, outputSize = 256): Promise<string> {
  const image = await loadImage(imageSrc);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const cropPixels: PixelCrop = {
    x: (image.naturalWidth - side) / 2,
    y: (image.naturalHeight - side) / 2,
    width: side,
    height: side,
  };
  return cropImageToCircle(imageSrc, cropPixels, outputSize);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
