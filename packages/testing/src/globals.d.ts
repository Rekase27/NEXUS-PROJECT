// Web-platform globals the doubles use. Node 22+ and every supported browser have them.
declare function setTimeout(handler: () => void, ms: number): unknown;
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean });
  decode(input?: Uint8Array): string;
}
