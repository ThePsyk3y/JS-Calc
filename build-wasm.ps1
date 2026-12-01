$ErrorActionPreference = 'Stop'

cargo build --offline --release --target wasm32-unknown-unknown
if ($LASTEXITCODE -ne 0) {
  throw 'Rust WebAssembly build failed.'
}

$outputDirectory = Join-Path $PSScriptRoot 'wasm'
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'target/wasm32-unknown-unknown/release/js_calc_core.wasm') -Destination (Join-Path $outputDirectory 'math_engine.wasm') -Force
Write-Host 'Built wasm/math_engine.wasm'
