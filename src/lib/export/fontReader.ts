// Big-endian reads over font bytes that come from a document.

/** A cursor over big-endian bytes that throws instead of reading past the end. */
export class Reader {
  private view: DataView;
  pos = 0;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private take(length: number): number {
    const at = this.pos;
    if (at + length > this.bytes.length) throw new RangeError("WOFF2 data out of bounds");
    this.pos += length;
    return at;
  }

  u8 = () => this.view.getUint8(this.take(1));
  u16 = () => this.view.getUint16(this.take(2));
  i16 = () => this.view.getInt16(this.take(2));
  u32 = () => this.view.getUint32(this.take(4));
  slice = (length: number) => {
    const at = this.take(length);
    return this.bytes.subarray(at, at + length);
  };

  base128(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      if (i === 0 && byte === 0x80) throw new RangeError("WOFF2 number has a leading zero");
      value = value * 128 + (byte & 0x7f);
      if (value > 0xffffffff) throw new RangeError("WOFF2 number overflows");
      if (!(byte & 0x80)) return value;
    }
    throw new RangeError("WOFF2 number too long");
  }

  u255(): number {
    const code = this.u8();
    if (code === 253) return this.u16();
    if (code === 254) return this.u8() + 506;
    if (code === 255) return this.u8() + 253;
    return code;
  }
}
