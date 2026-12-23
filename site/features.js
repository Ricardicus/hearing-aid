import {Tensor} from './vendor/transformers-4.3.2.js'

// Whisper expects 30 seconds of features. Compute just the speech plus enough
// zero samples to cover the last FFT window, then repeat its silent frame.
// That frame includes Whisper's clip-dependent log-mel normalization.
export async function whisperFeatures(extract,pcm){
  const {hop_length:hop,n_fft,nb_max_frames:width,n_samples}=extract.config
  const samples=Math.ceil((pcm.length+n_fft)/hop)*hop
  if(samples>=n_samples)return (await extract(pcm)).input_features
  const {input_features:short}=await extract(pcm,{max_length:samples})
  const [,bands,frames]=short.dims
  const padded=new Float32Array(bands*width)
  for(let band=0;band<bands;band++){
    const row=short.data.subarray(band*frames,(band+1)*frames)
    const offset=band*width
    padded.set(row,offset)
    padded.fill(row[frames-1],offset+frames,offset+width)
  }
  return new Tensor('float32',padded,[1,bands,width])
}
