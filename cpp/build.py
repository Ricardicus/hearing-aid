"""Rebuild the CPU (Emscripten 4.0.15) or WebGPU (7.0.5) runtime."""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
output = root / "site/cpp"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--webgpu", action="store_true")
parser.add_argument("repo", nargs="?", type=Path, help="Local whisper.cpp checkout")
args = parser.parse_args()
if args.webgpu:
    revision = "c331e9ca30b539cb5104150cabd654b6d6cd011c"
    name = "webgpu"
else:
    revision = "a8d002cfd879315632a579e73f0148d06959de36"  # whisper.cpp v1.7.6
    name = "whisper"


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


with tempfile.TemporaryDirectory() as tmp:
    temp = Path(tmp)
    src, build = temp / "src", temp / "build"
    repo = args.repo or temp / "whisper"
    if not args.repo:
        run("git", "init", "-q", repo)
        run("git", "-C", repo, "fetch", "--depth", "1",
            "https://github.com/ggml-org/whisper.cpp.git", revision)
    src.mkdir()
    with (temp / "source.tar").open("wb") as archive:
        run("git", "-C", repo, "archive", revision, stdout=archive)
    run("tar", "-xf", temp / "source.tar", "-C", src)
    # Upstream enables pthreads globally for its threaded demo. We run in
    # one dedicated worker, including on pages without SharedArrayBuffer.
    cmake = src / "CMakeLists.txt"
    cmake.write_text(cmake.read_text().replace(' -pthread"', '"'))
    config, flags = [], []
    exports = "_malloc,_free,_load_model,_transcribe"
    methods = "HEAPU8,HEAPF32,UTF8ToString"
    if args.webgpu:
        # A Swedish prompt followed by single-token greedy decoding never
        # needs a full 448-token batch. Limit the initial reservation only.
        # ggml and std::vector can still grow, and the KV context is unchanged.
        whisper = src / "src/whisper.cpp"
        code = whisper.read_text()
        for original, reduced in [
            ("state->logits.reserve(ctx->vocab.n_vocab * ctx->model.hparams.n_text_ctx);",
             "state->logits.reserve(ctx->vocab.n_vocab * 16);"),
            ("const int n_tokens = hparams.n_text_ctx;",
             "const int n_tokens = std::min(16, hparams.n_text_ctx);"),
        ]:
            if code.count(original) != 1:
                raise RuntimeError("Unexpected decoder allocator in whisper.cpp")
            code = code.replace(original, reduced)
        whisper.write_text(code)
        # Asyncify lets GPU waits yield even in browsers without JSPI.
        config = ["-DGGML_WEBGPU=ON", "-DGGML_WEBGPU_JSPI=OFF"]
        flags = ["-DCAPTION_WEBGPU", "--use-port=emdawnwebgpu", "-sASYNCIFY",
                 "-sASYNCIFY_STACK_SIZE=131072", "-fexceptions"]
        exports += ",_probe_gpu"
        methods += ",ccall"
    else:
        # WASM SIMD has native f32 lanes. Avoid software half conversions in
        # encoder attention, keeping the model weights and decoder cache intact.
        encoder = src / "src/whisper.cpp"
        code = encoder.read_text()
        assert code.count("wctx.itype") == 2
        encoder.write_text(code.replace("wctx.itype", "GGML_TYPE_F32"))
    run("emcmake", "cmake", "-S", src, "-B", build,
        "-DCMAKE_BUILD_TYPE=Release", "-DBUILD_SHARED_LIBS=OFF", "-DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm32",
        "-DWHISPER_BUILD_TESTS=OFF", "-DWHISPER_BUILD_EXAMPLES=OFF",
        "-DGGML_NATIVE=OFF", "-DGGML_OPENMP=OFF", "-DGGML_BLAS=OFF",
        "-DGGML_METAL=OFF", "-DGGML_CCACHE=OFF",
        "-DCMAKE_C_FLAGS=-msimd128", "-DCMAKE_CXX_FLAGS=-msimd128", *config)
    run("cmake", "--build", build, "--target", "whisper", "-j", "4")
    output.mkdir(exist_ok=True)
    lib = build / "ggml/src"
    backends = [lib / "libggml-cpu.a"]
    if args.webgpu:
        backends.insert(0, lib / "ggml-webgpu/libggml-webgpu.a")
    run("em++", "-std=c++20" if args.webgpu else "-std=c++17", "-O3", "-msimd128", "--no-entry", *flags,
        "-I", src / "include", "-I", src / "ggml/include", root / "cpp/caption.cpp",
        build / "src/libwhisper.a", lib / "libggml.a", *backends, lib / "libggml-base.a",
        "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sENVIRONMENT=worker", "-sFILESYSTEM=0",
        "-sALLOW_MEMORY_GROWTH=1", "-sSTACK_SIZE=4MB", "-sINITIAL_MEMORY=16MB",
        "-sEXPORTED_FUNCTIONS=" + exports, "-sEXPORTED_RUNTIME_METHODS=" + methods,
        "-o", output / (name + ".js"))
    (output / (name + ".wasm")).chmod(0o644)
    if args.webgpu:
        ports = subprocess.check_output(["em-config", "PORTS"], text=True).strip()
        dawn = Path(ports) / "emdawnwebgpu/emdawnwebgpu_pkg"
        licenses = [src / "LICENSE", dawn / "webgpu_cpp/LICENSE", dawn / "webgpu/src/LICENSE"]
        (output / "WEBGPU-LICENSE.txt").write_text("\n".join(f.read_text() for f in licenses))
    else:
        shutil.copyfile(src / "LICENSE", output / "LICENSE.txt")
