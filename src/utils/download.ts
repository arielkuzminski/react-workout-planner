import { isIosDevice, isStandaloneMode } from './pwa';

export type DownloadResult = 'downloaded' | 'shared' | 'cancelled';

const canShareFile = (file: File) => {
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
};

/**
 * Saves a text file. In an installed iOS PWA a plain `<a download>` is unreliable,
 * so the system share sheet ("Zachowaj w Plikach") is used there instead.
 * Must be called directly from a user gesture (no awaits before it).
 */
export const downloadTextFile = async (
  filename: string,
  content: string,
  mimeType: string,
): Promise<DownloadResult> => {
  const blob = new Blob([content], { type: mimeType });

  if (isIosDevice() && isStandaloneMode() && typeof File !== 'undefined') {
    const file = new File([blob], filename, { type: mimeType });
    if (canShareFile(file)) {
      try {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to the regular download.
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking synchronously can cancel the download in Safari/Firefox.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
};
