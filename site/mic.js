// Average native-rate input into 100 ms blocks of mono 16 kHz PCM.
class Microphone extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(1600)
    this.pos = this.phase = this.sum = this.count = 0
  }
  process(inputs) {
    const input = inputs[0][0]
    if (!input) return true
    for (const sample of input) {
      this.sum += sample
      this.count++
      this.phase += 16000
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate
        this.block[this.pos++] = this.sum / this.count
        this.sum = this.count = 0
        if (this.pos === this.block.length) {
          this.port.postMessage(this.block)
          this.pos = 0
        }
      }
    }
    return true
  }
}
registerProcessor('microphone', Microphone)
