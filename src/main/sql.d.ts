/** Vite's `?raw` import: the file's text, built into the bundle. */
declare module '*.sql?raw' {
  const text: string;
  export default text;
}
