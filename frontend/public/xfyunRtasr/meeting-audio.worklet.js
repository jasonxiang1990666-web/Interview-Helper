// Average input samples into 16 kHz mono PCM frames, preserving phase across blocks.
class MeetingAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ratio = sampleRate / 16000
    this.remaining = this.ratio
    this.sum = 0
    this.frame = new Int16Array(640)
    this.position = 0
  }

  process(inputs) {
    const channels = inputs[0]
    if (!channels || !channels.length) return true
    for (let i = 0; i < channels[0].length; i++) {
      let value = 0
      for (const channel of channels) value += channel[i] / channels.length
      let weight = 1
      while (weight > 0) {
        const used = Math.min(weight, this.remaining)
        this.sum += value * used
        this.remaining -= used
        weight -= used
        if (this.remaining < 1e-9) {
          const sample = Math.max(-1, Math.min(1, this.sum / this.ratio))
          this.frame[this.position++] = sample < 0 ? sample * 32768 : sample * 32767
          this.sum = 0
          this.remaining = this.ratio
          if (this.position === this.frame.length) {
            this.port.postMessage(this.frame.buffer, [this.frame.buffer])
            this.frame = new Int16Array(640)
            this.position = 0
          }
        }
      }
    }
    return true
  }
}
registerProcessor('meeting-audio-processor', MeetingAudioProcessor)
