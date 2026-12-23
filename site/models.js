import {bundled} from './config.js'
export const models = {
  base: {label:'Base', bytes:186292266, revision:'1499d2d2f0c7ed545bd6f2eec85287cf8d8c8b38'},
  tiny: {label:'Tiny',bytes:123975788,revision:'76d796af43a50fa34321efa562c9b9887a187463'},
  small: {label:'Small', bytes:410886836, revision:'3564d61a42fc210ceaa55a22a96dd64478959c78'},
  medium: {label:'Medium', bytes:989932260, revision:'0abe10b9d7f75d0902656e5c06c5c4d549604dc5'}
}
export function isBundled(key){
  return bundled.includes(key)
}
export const weights=['config.json','generation_config.json','tokenizer_config.json','tokenizer.json',
  'preprocessor_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']
export function modelFiles(key) {
  const name='KBLab/kb-whisper-'+key
  const revision=models[key].revision
  const prefix=!isBundled(key) ? 'https://huggingface.co/'+name+'/resolve/'+revision+'/' : './models/'+name+'/'
  return weights.map(file=>prefix+file)
}
