export const MAX_BULLETIN_IMAGE_CHARS = 340_000;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function isAllowedBulletinImageUrl(url: string): boolean {
  if (url === '') return true;
  if (url.length > MAX_BULLETIN_IMAGE_CHARS) return false;
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) return true;
  if (/^(\/src\/assets\/|https:\/\/).+$/.test(url)) return true;
  return false;
}

export function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      reject(new Error('Formato no compatible. Sube una imagen JPG, PNG o WebP.'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('La imagen supera los 10 MB. Selecciona un archivo más ligero.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        const maxDimension = 880;
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen en este navegador.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let quality = 0.8;
        let compressed = canvas.toDataURL('image/jpeg', quality);
        while (compressed.length > MAX_BULLETIN_IMAGE_CHARS && quality > 0.35) {
          quality -= 0.1;
          compressed = canvas.toDataURL('image/jpeg', quality);
        }

        if (compressed.length > MAX_BULLETIN_IMAGE_CHARS) {
          reject(new Error('La imagen es demasiado detallada. Intenta con una foto de menor resolución.'));
          return;
        }

        resolve(compressed);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
