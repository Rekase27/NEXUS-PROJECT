// The few web-platform globals this platform-neutral package uses. Node 22+
// and every supported browser provide them, so no Node or DOM types are
// needed (ADR-0003 §1).
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare const crypto: {
  readonly subtle: {
    digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer>;
  };
};
declare function structuredClone<T>(value: T): T;
