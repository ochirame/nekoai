declare module 'qrcode-terminal' {
  interface QRCodeOptions {
    small?: boolean;
  }
  
  function generate(data: string, options?: QRCodeOptions): void;
  
  export = generate;
  export { generate };
}