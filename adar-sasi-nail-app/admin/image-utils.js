(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AdarAdminImages = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const MAX_DIMENSION = 1200;
  const MAX_DATA_URL_LENGTH = 350000; // ~262KB binary, safe for free RTDB

  function scaledDimensions(width, height, maxDimension = MAX_DIMENSION) {
    if (!width || !height) throw new Error('מידות תמונה לא תקינות');
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  }
  function isAllowedImageUrl(value) {
    return typeof value === 'string' && value.length <= 400000 &&
      (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value) ||
       /^assets\/images\/[A-Za-z0-9_.\/-]+\.jpg$/.test(value) ||
       /^https:\/\/[^\s]+$/.test(value));
  }
  function galleryItem(imageUrl, caption, sortOrder, now = Date.now()) {
    if (!isAllowedImageUrl(imageUrl) || imageUrl.length > MAX_DATA_URL_LENGTH) throw new Error('התמונה גדולה מדי אחרי דחיסה');
    return { active: true, caption: String(caption || '').trim().slice(0, 120), imageUrl,
      sortOrder: Number(sortOrder) || now, createdAt: now, updatedAt: now };
  }
  async function compressImageFile(file) {
    if (!file || !file.type.startsWith('image/')) throw new Error('בחרי קובץ תמונה');
    const bitmap = await createImageBitmap(file);
    let { width, height } = scaledDimensions(bitmap.width, bitmap.height);
    for (const quality of [0.82, 0.76, 0.7, 0.64, 0.58]) {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_DATA_URL_LENGTH) return dataUrl;
      width = Math.round(width * 0.85); height = Math.round(height * 0.85);
    }
    throw new Error('התמונה עדיין גדולה מדי. נסי תמונה קטנה יותר.');
  }
  return { MAX_DIMENSION, MAX_DATA_URL_LENGTH, scaledDimensions, isAllowedImageUrl, galleryItem, compressImageFile };
});
