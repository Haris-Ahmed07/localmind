import { toWav16k } from './wav.js';

/** Decodes any audio file the browser knows (m4a, aac, webm, ogg, wav) into a 16 kHz mono WAV file. It needs no secure page. */
export async function blobToWav16k(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
    return toWav16k(channels, audio.sampleRate);
  } finally {
    await context.close();
  }
}

/** One recording: the mic stream and a MediaRecorder. The audio is decoded and made 16 kHz mono on stop. */
export class Recorder {
  private readonly chunks: Blob[] = [];

  private constructor(
    private readonly stream: MediaStream,
    private readonly recorder: MediaRecorder,
  ) {
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    });
  }

  /** Asks for the mic and starts. It rejects when the user says no. */
  static async start(): Promise<Recorder> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    try {
      const recorder = new MediaRecorder(stream);
      const instance = new Recorder(stream, recorder);
      recorder.start();
      return instance;
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      throw error;
    }
  }

  /** Stops and returns a 16 kHz mono WAV file. */
  async stop(): Promise<Uint8Array<ArrayBuffer>> {
    const ended = new Promise<void>((resolve) => this.recorder.addEventListener('stop', () => resolve(), { once: true }));
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    await ended;
    this.release();
    return blobToWav16k(new Blob(this.chunks, { type: this.recorder.mimeType }));
  }

  /** Stops and drops the audio. */
  cancel(): void {
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    this.release();
  }

  private release(): void {
    for (const track of this.stream.getTracks()) track.stop();
  }
}
