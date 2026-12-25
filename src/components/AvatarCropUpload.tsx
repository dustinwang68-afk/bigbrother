import { useCallback, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import type { Area } from 'react-easy-crop';
import { cropImageToCircle, readFileAsDataUrl, type PixelCrop } from '../lib/cropImage';

interface AvatarCropUploadProps {
  value: string | null; // 当前头像（圆形裁剪后的 data URL）
  onChange: (dataUrl: string) => void;
}

export function AvatarCropUpload({ value, onChange }: AvatarCropUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rawImage, setRawImage] = useState<string | null>(null); // 原图，裁剪中
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [pixelCrop, setPixelCrop] = useState<PixelCrop | null>(null);
  const [saving, setSaving] = useState(false);

  const onCropComplete = useCallback((_croppedArea: Area, croppedAreaPixels: Area) => {
    setPixelCrop(croppedAreaPixels);
  }, []);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // 允许重复选择同一个文件
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      window.alert('请选择图片文件');
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    setRawImage(dataUrl);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setPixelCrop(null);
  }

  async function handleConfirmCrop() {
    if (!rawImage || !pixelCrop) return;
    setSaving(true);
    try {
      const circular = await cropImageToCircle(rawImage, pixelCrop);
      onChange(circular);
      setRawImage(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full bg-white/10">
          {value ? (
            <img src={value} alt="头像预览" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-white/40">无头像</div>
          )}
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-11 rounded-xl bg-white/10 px-4 py-2 text-sm font-medium"
        >
          上传头像
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileSelected}
        />
      </div>

      {rawImage && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4">
          <div className="relative flex-1 overflow-hidden rounded-xl">
            <Cropper
              image={rawImage}
              crop={crop}
              zoom={zoom}
              aspect={1}
              cropShape="round"
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={onCropComplete}
            />
          </div>
          <div className="mt-4 flex items-center gap-3">
            <span className="text-xs text-white/60">缩放</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1"
            />
          </div>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              onClick={() => setRawImage(null)}
              className="min-h-11 flex-1 rounded-xl bg-white/10 px-4 py-3 font-medium"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirmCrop}
              disabled={saving || !pixelCrop}
              className="min-h-11 flex-1 rounded-xl bg-brand-accent px-4 py-3 font-medium disabled:opacity-50"
            >
              {saving ? '处理中…' : '确认裁剪'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
