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
dist=https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist
download vendor/transformers-4.3.2.js "$dist/transformers.min.js"
dist=https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist
for ext in mjs wasm; do
  file=ort-wasm-simd-threaded.asyncify.$ext
  download vendor/$file "$dist/$file"
done
model=KBLab/kb-whisper-base
for file in config.json generation_config.json tokenizer.json tokenizer_config.json preprocessor_config.json onnx/{encoder_model,decoder_model_merged}_quantized.onnx; do
  download models/$model/$file "https://huggingface.co/$model/resolve/1499d2d2f0c7ed545bd6f2eec85287cf8d8c8b38/$file"
done
shasum -a 256 -c ../checksums.txt
