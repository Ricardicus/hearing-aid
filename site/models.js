export const models = {
  base: {label:'Base', bytes:186292266},
  small: {label:'Small', bytes:410886836, revision:'3564d61a42fc210ceaa55a22a96dd64478959c78'},
  medium: {label:'Medium', bytes:989932260, revision:'0abe10b9d7f75d0902656e5c06c5c4d549604dc5'}
}
export function modelFiles(key) {
  const name='KBLab/kb-whisper-'+key
  const revision=models[key].revision
  const prefix=revision ? 'https://huggingface.co/'+name+'/resolve/'+revision+'/' : './models/'+name+'/'
  return ['config.json','generation_config.json','tokenizer_config.json','tokenizer.json',
    'preprocessor_config.json','onnx/encoder_model_quantized.onnx',
    'onnx/decoder_model_merged_quantized.onnx'].map(file=>prefix+file)
}
