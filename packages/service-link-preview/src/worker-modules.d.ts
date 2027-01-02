/** Binary modules as the Cloudflare Vite plugin bundles them into a Worker. */
declare module '*.bin' {
  const bytes: ArrayBuffer;
  export default bytes;
}
declare module '*.wasm' {
  const module: WebAssembly.Module;
  export default module;
}
