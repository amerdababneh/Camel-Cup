let asked: Promise<unknown> | null = null;

/**
 * Before its first peer connection, a browser on a PC may look through the video hardware, and its page stands still
 * for seconds (Chrome on Windows). Asked about video beforehand, it looks in the background instead. Only the looking
 * matters, the game sends no video. Asked as the page starts on a PC, and awaited before PeerJS loads.
 */
export function prepareLinks(): Promise<unknown> {
  const video = { contentType: 'video/VP8', width: 640, height: 360, bitrate: 1e6, framerate: 30 };
  const answer = async () => navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video });
  return (asked ??= Promise.race([answer().catch(() => {}), new Promise((r) => setTimeout(r, 10000))]));
}
