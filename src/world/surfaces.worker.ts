import { jobs } from './surfaces';

self.onmessage = ({ data }: MessageEvent<keyof typeof jobs>) => {
  const result = jobs[data]();
  const buffers: Transferable[] = [];
  function collect(value: unknown) {
    if (value instanceof ImageData) buffers.push(value.data.buffer);
    else if (ArrayBuffer.isView(value)) buffers.push(value.buffer as ArrayBuffer);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  }
  collect(result);
  self.postMessage(result, { transfer: buffers });
};
