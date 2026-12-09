declare module '*.scss';

// Vite answers an import with ?url with the URL it serves the file at.
declare module '*?url' {
  const url: string;
  export default url;
}
