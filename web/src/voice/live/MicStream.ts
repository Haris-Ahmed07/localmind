import { CAPTURE_WORKLET_SOURCE } from './captureWorklet.js';

export type ChunkHandler = (samples: Float32Array, sampleRate: number) => void;

/** A continuous mic stream. An AudioWorklet sends small blocks of samples to the handler. */
export class MicStream {
  private constructor(
    private readonly stream: MediaStream,
    private readonly context: AudioContext,
  ) {}

  /** Asks for the mic. It rejects when the user says no or the page is not secure. */
  static async open(onChunk: ChunkHandler): Promise<MicStream> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const context = new AudioContext();
    try {
      const moduleUrl = URL.createObjectURL(new Blob([CAPTURE_WORKLET_SOURCE], { type: 'text/javascript' }));
      try {
        await context.audioWorklet.addModule(moduleUrl);
      } finally {
        URL.revokeObjectURL(moduleUrl);
      }
      await context.resume();
      const node = new AudioWorkletNode(context, 'capture-processor');
      node.port.onmessage = (event: MessageEvent<Float32Array>) => onChunk(event.data, context.sampleRate);
      // Some browsers only run a worklet that reaches the output. A gain of 0 keeps the mic silent.
      const mute = context.createGain();
      mute.gain.value = 0;
      context.createMediaStreamSource(stream).connect(node);
      node.connect(mute).connect(context.destination);
      return new MicStream(stream, context);
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      await context.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    for (const track of this.stream.getTracks()) track.stop();
    await this.context.close();
  }
}
