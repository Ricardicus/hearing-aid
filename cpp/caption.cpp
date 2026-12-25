#include "whisper.h"
#include <emscripten.h>
#include <cstdlib>
#include <string>

#ifdef CAPTION_WEBGPU
#include "ggml-backend.h"

// Device loss can arrive between calls, without a failed return code.
EM_JS(void, gpu_error, (const char *message), {
    postMessage({error: UTF8ToString(message)});
});

// Probe ggml itself before downloading weights. Its WebGPU registry only
// exposes a GPU when the adapter supports the required shader features.
extern "C" int probe_gpu() {
    whisper_log_set([](ggml_log_level level, const char *message, void *) {
        if (level == GGML_LOG_LEVEL_ERROR) gpu_error(message);
    }, nullptr);
    return ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_GPU) != nullptr;
}
#endif

// One instance per dedicated worker. Terminating it releases the entire heap.
static whisper_context *context;
static whisper_state *state;

EM_JS(void, partial, (const char *text), {
    Module['onCaption'](UTF8ToString(text));
});

// With greedy decoding there is a single sequence. Publish complete words
// while the model works, and stop token loops on clipped speech.
static void progress(whisper_context *ctx, whisper_state *, const whisper_token_data *tokens,
                     int count, float *logits, void *) {
    if (!count) return;
    for (int period = 1; period <= 4 && count >= period * 3; ++period) {
        int i = count - 1;
        while (i >= count - 2*period && tokens[i].id == tokens[i-period].id) --i;
        if (i < count - 2*period) {
            logits[whisper_token_eot(ctx)] = 1e6f;
            return;
        }
    }
    if (count < 2 || whisper_token_to_str(ctx, tokens[count-1].id)[0] != ' ') return;
    std::string text;
    for (int i = 0; i < count-1; ++i) {
        if (tokens[i].id < whisper_token_eot(ctx)) text += whisper_token_to_str(ctx, tokens[i].id);
    }
    partial(text.c_str());
}

extern "C" int load_model(void *bytes, size_t length, int flash_attention) {
    auto params = whisper_context_default_params();
#ifdef CAPTION_WEBGPU
    params.use_gpu = true;
    params.flash_attn = flash_attention != 0;
#else
    (void) flash_attention;
    params.use_gpu = false;
#endif
    context = whisper_init_from_buffer_with_params_no_state(bytes, length, params);
    // Reuse the download buffer's space when allocating inference state.
    std::free(bytes);
    if (!context) return 0;
    state = whisper_init_state(context);
    return state != nullptr;
}

extern "C" const char *transcribe(const float *pcm, int samples, int audio_ctx) {
    static std::string result;
    result.clear();
    auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = 1;
    p.language = "sv";
    p.no_context = p.no_timestamps = p.single_segment = true;
    p.print_progress = p.print_realtime = p.print_timestamps = false;
    p.greedy.best_of = 1;
    p.temperature_inc = 0;
    p.max_tokens = 64;
    p.logits_filter_callback = progress;
    p.audio_ctx = audio_ctx;
    if (whisper_full_with_state(context, state, p, pcm, samples)) return nullptr;
    for (int i = 0; i < whisper_full_n_segments_from_state(state); ++i)
        result += whisper_full_get_segment_text_from_state(state, i);
    return result.c_str();
}
