/** Files on their way before they are needed. */
const coming = new Map<string, Promise<Blob>>();

/** Starts a download, to have the file at hand when it is opened. Until then it costs the main thread next to nothing. */
export function fetchAhead(url: string): Promise<Blob> {
  let file = coming.get(url);
  if (!file) {
    file = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.blob();
    });
    file.catch(() => {}); // told when it is opened
    coming.set(url, file);
  }
  return file;
}

export function fetchFile(url: string): Promise<Blob> {
  const file = fetchAhead(url);
  coming.delete(url);
  return file;
}
