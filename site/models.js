import {bundled} from './config.js'
const baseRevision='1499d2d2f0c7ed545bd6f2eec85287cf8d8c8b38'
export const models = {
  base: {label:'Base', bytes:186292266, revision:baseRevision},
  baseq4: {label:'Base Q4',family:'base',dtype:'q4',bytes:146485903,revision:baseRevision},
  baseq4f16: {label:'Base Q4F16',family:'base',dtype:'q4f16',bytes:86644085,revision:baseRevision},
  tiny: {label:'Tiny',bytes:123975788,revision:'76d796af43a50fa34321efa562c9b9887a187463'},
  small: {label:'Small', bytes:410886836, revision:'3564d61a42fc210ceaa55a22a96dd64478959c78'},
  medium: {label:'Medium', bytes:989932260, revision:'0abe10b9d7f75d0902656e5c06c5c4d549604dc5'}
}
// GGML Q5_0 weights at the same pinned KBLab revisions as the ONNX models.
export const ggml = {
  tiny: {bytes:29875738,sha256:'98d46b7d23e5528d006e8a42e29eb0cb39b44bed94e1329f10f57d1fd15c658b'},
  base: {bytes:55295450,sha256:'aead29b356bca8840e72a8dc2286e2d69e6702639751a1e60cb3c8eacefec546'},
  small: {bytes:175209680,sha256:'6768836a51abc902e420c613153e6d418c90ea2774e913274d02ab23170225b7'},
  medium: {bytes:539212484,sha256:'7f8762e0ade9e0073674c0d5acae942a0b1ea98add9baa008ee89c94eaba43d0'}
}
export function isBundled(key){
  return bundled.includes(key)
}
export function modelName(key){
  return 'KBLab/kb-whisper-'+(models[key].family||key)
}
export function weights(key){
  const suffix=models[key].dtype||'quantized'
  return ['config.json','generation_config.json','tokenizer_config.json','tokenizer.json',
      'preprocessor_config.json',`onnx/encoder_model_${suffix}.onnx`,`onnx/decoder_model_merged_${suffix}.onnx`]
}
export function modelFiles(key,cpp=false) {
  const name=modelName(key)
  const revision=models[key].revision
  const remote='https://huggingface.co/'+name+'/resolve/'+revision+'/'
  if(cpp)return [remote+'ggml-model-q5_0.bin']
  const prefix=!isBundled(key) ? remote : './models/'+name+'/'
  return weights(key).map(file=>prefix+file)
}
