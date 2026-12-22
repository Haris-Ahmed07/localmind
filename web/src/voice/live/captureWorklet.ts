/** The block size that the worklet sends. At 48 kHz it is about 21 ms. */
const CAPTURE_BLOCK = 1024;

/** Source of the AudioWorklet. It runs in the audio thread, so it is a string and loads from a Blob URL. */
export const CAPTURE_WORKLET_SOURCE = `
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(${CAPTURE_BLOCK});
    this.filled = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.block[this.filled++] = channel[i];
        if (this.filled === this.block.length) {
          this.port.postMessage(this.block, [this.block.buffer]);
          this.block = new Float32Array(${CAPTURE_BLOCK});
          this.filled = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('capture-processor', CaptureProcessor);
`;
