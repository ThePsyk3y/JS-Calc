# JS-Calc

A nostalgic scientific calculator with a Rust math engine compiled to WebAssembly. Rust handles expression parsing and scientific calculations; a small JavaScript browser bridge connects it to DOM events, local storage, Canvas, and network requests.

## Run it

Serve this folder over `localhost` or HTTPS (for example, `python -m http.server 8000`) and open the local address. A server is required because browsers restrict WebAssembly loading from `file://` URLs. The compiled math engine is included, so you do not need Rust just to run the calculator.

## Rust math engine

The parser and calculator functions live in `src/lib.rs`; there is no JavaScript math evaluator. The small `js/browser-bridge.js` adapter connects Rust/WASM to the browser UI. To rebuild the WebAssembly module, install Rust and its `wasm32-unknown-unknown` target, then run `./build-wasm.ps1` in PowerShell. The build has no third-party Rust dependencies.

## Features

- Arithmetic expressions with parentheses, operator precedence, powers, factorial, percentages, and implicit multiplication.
- Rust-powered expression parsing and scientific math, compiled to WebAssembly.
- Trigonometry (DEG/RAD), inverse trig functions, square root, logarithms, absolute value, exponentials, π, and e.
- Keyboard input, editable expressions, answer recall, copy result, and a keyboard shortcut guide.
- Graph explorer for up to five functions with adjustable x-range, automatic y-scaling, zoom, pan, and live coordinate tracing.
- Optional AI math tutor for explanations, practice problems, and word problems, using an OpenAI-compatible chat completions endpoint.
- Persistent calculation history, memory, and dark/light themes, stored on this device.
- Progressive Web App manifest and service worker for installation and offline use.
- Responsive layout, accessible labels, focus states, and reduced-motion support.

## AI assistant

Choose **Ask AI**, open **API settings**, and enter an API endpoint, model name, and your provider's API key. The default endpoint and model target OpenAI's chat completions API; compatible providers can be used by changing the endpoint and model. The API key is held in `sessionStorage` for the current browser session and is sent directly from the browser to your selected endpoint. The endpoint and model preference are saved locally. No AI key or server is bundled with this project. Your prompts and the visible calculator expression/result are sent to that provider when you ask a question. The provider must allow browser requests from this app (CORS).

## Graphing

Choose **Graph** and enter a function using `x`, such as `sin(x)` or `x^2 / 10`. Enter up to five functions on separate lines or separated with semicolons. Set the x-range and select **Plot graph**. Scroll over the plot to zoom around the pointer, drag to pan, or move the pointer to inspect coordinates. Trigonometric functions follow the calculator's DEG/RAD setting.

## Keyboard

Use number and operator keys to enter expressions, `Enter` to calculate, `Backspace` to delete, `Escape` to clear, `p` for π, and `Ctrl/⌘ + K` for the shortcut guide.
