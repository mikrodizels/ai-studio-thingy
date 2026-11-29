export class AudioRecorder {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: AudioWorkletNode | null = null;
  private isMuted: boolean = false;
  public analyserNode: AnalyserNode | null = null;

  constructor(public sampleRate = 16000) {}

  async start(onData: (base64: string, rms: number) => void) {
    try {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      this.stream.getAudioTracks().forEach((track) => {
        track.enabled = !this.isMuted;
      });
      this.audioContext = new AudioContext({ sampleRate: this.sampleRate });
      this.source = this.audioContext.createMediaStreamSource(this.stream);
      
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 64;
      this.analyserNode.smoothingTimeConstant = 0.8;
      this.source.connect(this.analyserNode);

      const workletCode = `
        class PCMProcessor extends AudioWorkletProcessor {
          constructor() {
            super();
            this.buffer = new Int16Array(2048);
            this.index = 0;
          }
          process(inputs, outputs, parameters) {
            const input = inputs[0];
            if (input && input.length > 0) {
              const channel = input[0];
              for (let i = 0; i < channel.length; i++) {
                let val = Math.max(-1, Math.min(1, channel[i]));
                this.buffer[this.index++] = val < 0 ? val * 0x8000 : val * 0x7FFF;
                if (this.index >= this.buffer.length) {
                  this.port.postMessage(this.buffer);
                  this.buffer = new Int16Array(2048);
                  this.index = 0;
                }
              }
            }
            return true;
          }
        }
        registerProcessor('pcm-processor', PCMProcessor);
      `;
      
      const blob = new Blob([workletCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await this.audioContext.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      this.processor = new AudioWorkletNode(this.audioContext, 'pcm-processor');
      
      this.processor.port.onmessage = (e) => {
        if (this.isMuted) return;
        const buffer = e.data as Int16Array;
        let sumSquares = 0;
        for (let i = 0; i < buffer.length; i++) {
          const sample = buffer[i] / 32768;
          sumSquares += sample * sample;
        }
        const rms = buffer.length > 0 ? Math.sqrt(sumSquares / buffer.length) : 0;

        const bytes = new Uint8Array(buffer.buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        onData(btoa(binary), rms);
      };

      this.source.connect(this.processor);
      this.processor.connect(this.audioContext.destination);
      
    } catch (err) {
      console.error('Failed to start audio recording', err);
    }
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }

  stop() {
    this.isMuted = false;
    this.processor?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach(t => t.stop());
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close();
    }
  }
}
