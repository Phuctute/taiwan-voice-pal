class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSamples = 1600; // ~100ms at 16kHz
    this.buffer = new Int16Array(this.chunkSamples);
    this.offset = 0;
    this.sumSq = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) return true;

    // Downsample from AudioContext native sampleRate to 16kHz via linear interpolation
    const ratio = sampleRate / this.targetRate;
    const outLen = Math.max(1, Math.floor(input.length / ratio));

    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[idx] ?? 0;
      const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
      const sample = Math.max(-1, Math.min(1, s0 + frac * (s1 - s0)));

      this.sumSq += sample * sample;
      this.buffer[this.offset++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;

      if (this.offset >= this.chunkSamples) {
        const rms = Math.min(1, Math.sqrt(this.sumSq / this.chunkSamples) * 3.5);
        const out = this.buffer.slice(0, this.chunkSamples);
        this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
        this.offset = 0;
        this.sumSq = 0;
      }
    }

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
