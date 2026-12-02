// Convert a picked image file into a compact data URL entirely in the
// browser. The hosted site's filesystem is read-only, so server-side file
// uploads cannot be stored; a resized data URL saved in the database works
// everywhere and needs no file storage (same approach as PC Builder icons).
export function fileToImageDataUrl(file: File, maxDim = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || '');
        if (url.length > 300_000) reject(new Error('That SVG is too large. Please use a smaller file.'));
        else resolve(url);
      };
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.readAsDataURL(file);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Image processing is not available in this browser.'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/webp', 0.85);
      if (url.length > 1_000_000) {
        reject(new Error('That image is too large even after resizing. Please use a smaller image.'));
        return;
      }
      resolve(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read that image file.'));
    };
    img.src = objectUrl;
  });
}
