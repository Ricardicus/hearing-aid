// Run with the same synthetic Swedish WAV and local server as browser.cjs.
// Use WebKit's real worker/GPU implementation, without opening the microphone.
import AppKit
import WebKit

let app = NSApplication.shared
let env = ProcessInfo.processInfo.environment
let port = Int(env["PORT"] ?? "8787")!
let engine = env["ENGINE"] ?? "cpp-gpu"
precondition(["cpp", "cpp-gpu"].contains(engine))
let clip = try Data(contentsOf: URL(fileURLWithPath: "/tmp/hearing-sv.wav"))

class Test: NSObject, WKNavigationDelegate {
    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        guard view.url?.host == "127.0.0.1" else { exit(1) }
        view.callAsyncJavaScript("""
            const audio = new OfflineAudioContext(1, 1, 16000)
            const wav = Uint8Array.from(atob(clip), c => c.charCodeAt(0))
            const buffer = await audio.decodeAudioData(wav.buffer)
            const pcm = buffer.getChannelData(0)
            const worker = new Worker('./cpp-worker.js', {type:'module'})
            const times = []
            return await new Promise((resolve, reject) => {
              worker.onerror = event => reject(Error(event.message))
              worker.onmessage = ({data}) => {
                if (data.error) return reject(Error(data.error))
                if (data.ready && data.device !== engine) return reject(Error('Unexpected engine'))
                if (data.elapsed !== undefined) {
                  if (!data.text.includes('Stockholm')) return reject(Error(data.text))
                  times.push(data.elapsed)
                  if (times.length === 3) {
                    worker.terminate()
                    return resolve({engine, milliseconds:times, text:data.text})
                  }
                }
                if (data.ready || data.elapsed !== undefined) worker.postMessage({id:times.length, pcm})
              }
              worker.postMessage({model:'tiny', device:engine})
            })
            """, arguments: ["clip": clip.base64EncodedString(), "engine": engine],
            in: nil, in: .page) { result in
                switch result {
                case .success(let value): print(value); exit(0)
                case .failure(let error): print(error); exit(1)
                }
            }
    }
}

let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
if #available(macOS 14, *) { config.preferences.inactiveSchedulingPolicy = .none }
let test = Test()
let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: config)
view.navigationDelegate = test
view.load(URLRequest(url: URL(string: "http://127.0.0.1:\(port)/")!))
DispatchQueue.main.asyncAfter(deadline: .now()+120) { print("WebKit timeout"); exit(1) }
app.run()
