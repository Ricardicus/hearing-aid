"""Rebuild the checked-in browser runtime with Emscripten 4.0.15."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
output = root / "site/cpp"
revision = "a8d002cfd879315632a579e73f0148d06959de36"  # whisper.cpp v1.7.6


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


with tempfile.TemporaryDirectory() as tmp:
    temp = Path(tmp)
    src, build = temp / "src", temp / "build"
    if len(sys.argv) > 1:
        repo = Path(sys.argv[1]).resolve()
    else:
        repo = temp / "whisper"
        run("git", "clone", "--depth", "1", "--branch", "v1.7.6",
            "https://github.com/ggml-org/whisper.cpp.git", repo)
    src.mkdir()
    with (temp / "source.tar").open("wb") as archive:
        run("git", "-C", repo, "archive", revision, stdout=archive)
    run("tar", "-xf", temp / "source.tar", "-C", src)
    # Upstream enables pthreads globally for its threaded demo. We run in
    # one dedicated worker, including on pages without SharedArrayBuffer.
    cmake = src / "CMakeLists.txt"
    cmake.write_text(cmake.read_text().replace(' -pthread"', '"'))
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
        "-DCMAKE_C_FLAGS=-msimd128", "-DCMAKE_CXX_FLAGS=-msimd128")
    run("cmake", "--build", build, "--target", "whisper", "-j", "4")
    output.mkdir(exist_ok=True)
    lib = build / "ggml/src"
    run("em++", "-std=c++17", "-O3", "-msimd128", "--no-entry",
        "-I", src / "include", "-I", src / "ggml/include", root / "cpp/caption.cpp",
        build / "src/libwhisper.a", lib / "libggml.a", lib / "libggml-cpu.a", lib / "libggml-base.a",
        "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sENVIRONMENT=worker", "-sFILESYSTEM=0",
        "-sALLOW_MEMORY_GROWTH=1", "-sSTACK_SIZE=4MB", "-sINITIAL_MEMORY=16MB",
        "-sEXPORTED_FUNCTIONS=_malloc,_free,_load_model,_transcribe",
        "-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF32,UTF8ToString",
        "-o", output / "whisper.js")
    shutil.copyfile(src / "LICENSE", output / "LICENSE.txt")
    (output / "whisper.wasm").chmod(0o644)
