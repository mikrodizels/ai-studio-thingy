export class AudioStreamer {
  private context: AudioContext;
  private nextTime: number = 0;
  private gainNode: GainNode;
  private muteGainNode: GainNode;
  private isMuted: boolean = false;
  public analyserNode: AnalyserNode;

  constructor(context: AudioContext) {
    this.context = context;
    this.gainNode = this.context.createGain();
    this.analyserNode = this.context.createAnalyser();
    this.analyserNode.fftSize = 64;
    this.analyserNode.smoothingTimeConstant = 0.8;
    this.muteGainNode = this.context.createGain();
    this.muteGainNode.gain.setValueAtTime(1, this.context.currentTime);
    this.gainNode.connect(this.analyserNode);
    this.analyserNode.connect(this.muteGainNode);
    this.muteGainNode.connect(this.context.destination);
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
    const now = this.context.currentTime;
    this.muteGainNode.gain.cancelScheduledValues(now);
    this.muteGainNode.gain.setTargetAtTime(muted ? 0 : 1, now, 0.015);
  }

  getMuted(): boolean {
    return this.isMuted;
  }

  addPCM16(base64: string) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const int16Array = new Int16Array(bytes.buffer);
    const float32Array = new Float32Array(int16Array.length);
    for (let i = 0; i < int16Array.length; i++) {
      float32Array[i] = int16Array[i] / 32768;
    }

    const buffer = this.context.createBuffer(1, float32Array.length, 24000);
    buffer.getChannelData(0).set(float32Array);

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gainNode);

    if (this.nextTime < this.context.currentTime) {
      this.nextTime = this.context.currentTime + 0.1;
    }
    source.start(this.nextTime);
    this.nextTime += buffer.duration;
  }
  
  getRemainingPlaybackMs(): number {
    if (this.nextTime <= this.context.currentTime) return 0;
    return Math.ceil((this.nextTime - this.context.currentTime) * 1000);
  }

  stop() {
    this.nextTime = 0;
    const prevGain = this.gainNode;
    const now = this.context.currentTime;
    prevGain.gain.cancelScheduledValues(now);
    prevGain.gain.setValueAtTime(0, now);

    this.gainNode = this.context.createGain();
    this.gainNode.connect(this.analyserNode);

    setTimeout(() => {
      try {
        prevGain.disconnect();
      } catch {}
    }, 100);
  }
}
