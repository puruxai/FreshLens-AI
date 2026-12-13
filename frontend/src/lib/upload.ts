export const MAX_IMAGE_SIZE_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGE_SIZE_MB = 4;

export function validateImageUploadSize(file: File): string | null {
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    const fileSizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `File is too large (${fileSizeMb} MB). Maximum allowed image size is ${MAX_IMAGE_SIZE_MB} MB.`;
  }
  return null;
}
