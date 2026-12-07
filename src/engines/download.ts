export function downloadFile(data: Blob, title: string, extension: string) {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').trim().slice(0, 150) || 'Bayan Studio'}.${extension}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
