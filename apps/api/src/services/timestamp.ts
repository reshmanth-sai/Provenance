import crypto from "crypto";

// Just enough of the RFC 3161 format to ask for a timestamp and to see that the answer is for our question.
// Anyone can check the service's signature on a saved reply with: openssl ts -verify

const SHA256 = Buffer.from("300d06096086480165030402010500", "hex"); // "the hash is SHA-256"

const der = (tag: number, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag, body.length]), body]); // every part here is under 128 bytes
};

export function timestampQuery(hash: Buffer) {
  const nonce = crypto.randomBytes(8);
  nonce[0] = (nonce[0] & 0x7f) | 0x40; // a positive number with no leading zeros, so it comes back byte for byte
  const query = der(0x30,
    der(0x02, Buffer.from([1])), // version
    der(0x30, SHA256, der(0x04, hash)),
    der(0x02, nonce),
    der(0x01, Buffer.from([0xff])), // include the service's certificate
  );
  return { query, nonce };
}

/** Returns the time in the reply, or throws if it was refused or is about something else. */
export function readReply(reply: Buffer, hash: Buffer, nonce: Buffer): Date {
  const start = (at: number) => at + 2 + (reply[at + 1] & 0x80 ? reply[at + 1] & 0x7f : 0); // skips a tag and its length
  const status = start(start(0)); // reply > status info > status number
  if (reply[status] !== 0x02 || reply[status + 1] !== 1 || reply[status + 2] > 1) throw new Error("The timestamp service refused");

  const asked = reply.indexOf(der(0x04, hash));
  if (asked === -1 || !reply.includes(der(0x02, nonce))) throw new Error("The timestamp is for something else");
  const serial = asked + 2 + hash.length;
  const time = serial + 2 + reply[serial + 1];
  const text = reply[time] === 0x18 ? reply.toString("latin1", time + 2, time + 2 + reply[time + 1]) : "";
  const [, y, mo, d, h, mi, s, ms] = text.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\.\d+)?Z$/) ?? [];
  if (!y) throw new Error("The timestamp has no readable time");
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${(ms ?? "").slice(0, 4)}Z`);
}
