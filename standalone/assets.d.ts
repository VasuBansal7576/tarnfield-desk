declare module '*.wasm' {
  const data: Uint8Array<ArrayBuffer>
  export default data
}
declare module '*.sql' {
  const query: string
  export default query
}
