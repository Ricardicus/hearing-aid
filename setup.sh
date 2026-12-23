#!/bin/bash
set -eu
cd "$(dirname "$0")/site"
download(){
  if [ ! -s "$1" ]; then
    curl -fsSL --retry 2 "$2" -o "$1.part"
    mv "$1.part" "$1"
  fi
}
mkdir -p vendor models/KBLab/kb-whisper-base/onnx
dist=https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist
download vendor/transformers.js "$dist/transformers.min.js"
for ext in mjs wasm; do
  file=ort-wasm-simd-threaded.jsep.$ext
  download vendor/$file "$dist/$file"
done
model=KBLab/kb-whisper-base
for file in config.json generation_config.json tokenizer.json tokenizer_config.json preprocessor_config.json onnx/{encoder_model,decoder_model_merged}_quantized.onnx; do
  download models/$model/$file "https://huggingface.co/$model/resolve/1499d2d2f0c7ed545bd6f2eec85287cf8d8c8b38/$file"
done
shasum -a 256 -c ../checksums.txt
