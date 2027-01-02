// The player's own sound files for drop alerts: up to MAX_FILES, each kept in
// the plugin's storage in pieces (a value there is at most 1 MB), listed in
// every alert's Sound menu as "file:<id>". Chosen in the meter's picker where
// it has one (a2.pickFile), else the page's own. The page may load no media, so a
// file is decoded and played through Web Audio (sounds.js's playClip). No
// page code here, so it can be tried on its own (as Death Recap's sounds.js).
globalThis.LedgerSounds = (() => {
  const MAX_FILES = 4;
  // As PvP Tracker's, and the meter's picker hands over at most this: four
  // files kept as base64 come to about 22 MB of the meter's 32 MB a plugin.
  const MAX_BYTES = 4 * 1024 * 1024;
  // An alert plays at most this much of a file: a whole song, decoded, would
  // keep tens of MB in memory for the Ledger's whole run.
  const MAX_SECONDS = 10;
  const FADE_SECONDS = 0.25;
  // Base64 characters per stored piece: well under the 1 MB a value may be.
  const PIECE = 750_000;
  const MAX_PIECES = Math.ceil(Math.ceil(MAX_BYTES / 3) * 4 / PIECE);
  const ACCEPT = "audio/*,.mp3,.ogg,.oga,.wav,.flac,.m4a,.aac,.opus,.webm";

  // Storage: the list of files ({ id, name, size, pieces }), and each file's
  // pieces (keys are letters, digits, '-' and '_').
  const LIST_KEY = "alertSoundFiles";
  const pieceKey = (id, i) => `alertSound-${id}-${i}`;
  const ID = /^[a-z0-9]{1,16}$/;

  // An alert's sound: a built-in's name, "off", "" (the default) or a file's.
  const soundOf = (id) => `file:${id}`;
  const fileOf = (sound) => (typeof sound === "string" && sound.startsWith("file:") ? sound.slice(5) : null);

  // A new id, not one of `taken`.
  function newId(taken, now = Date.now()) {
    let n = now;
    while (taken.includes(n.toString(36))) n += 1;
    return n.toString(36);
  }

  // The saved list, with anything malformed left out.
  const list = (saved) => (Array.isArray(saved) ? saved : [])
    .filter((f) => f && ID.test(f.id) && Number.isInteger(f.pieces) && f.pieces > 0 && f.pieces <= MAX_PIECES)
    .map((f) => ({ id: f.id, name: String(f.name || "?").slice(0, 120), size: Number(f.size) || 0, pieces: f.pieces }))
    .filter((f, i, all) => all.findIndex((g) => g.id === f.id) === i)
    .slice(0, MAX_FILES);

  function toBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(text) {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const pieces = (text) => {
    const out = [];
    for (let i = 0; i < text.length; i += PIECE) out.push(text.slice(i, i + PIECE));
    return out.length ? out : [""];
  };

  // A file's name as shown: no folder, at most `max` characters.
  const shortName = (name, max = 40) => {
    const base = String(name || "").split(/[\\/]/).pop() || "?";
    return base.length > max ? `${base.slice(0, max - 1)}…` : base;
  };

  // A decoded sound cut to MAX_SECONDS, its end faded out so the cut doesn't
  // click; `make` makes an AudioBuffer ({ length, numberOfChannels, sampleRate }).
  function trimmed(buffer, make) {
    const keep = Math.floor(MAX_SECONDS * buffer.sampleRate);
    if (!(buffer.length > keep)) return buffer;
    const out = make({ length: keep, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
    const fade = Math.min(keep, Math.floor(FADE_SECONDS * buffer.sampleRate));
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const data = out.getChannelData(c);
      data.set(buffer.getChannelData(c).subarray(0, keep));
      for (let i = 0; i < fade; i++) data[keep - fade + i] *= 1 - (i + 1) / fade;
    }
    return out;
  }

  // A file from the meter's picker (a2.pickFile, meter 2.1.33 on: a frame's
  // own file input opens nothing in the meter on Windows) as a chosen File:
  // its name, size and bytes; one too big keeps a size that says so.
  const fromPicked = (f) => ({
    name: String(f.name || "?"),
    size: f.tooBig ? Math.max(Number(f.size) || 0, MAX_BYTES + 1) : f.bytes.length,
    arrayBuffer: async () => f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength),
  });

  return { MAX_FILES, MAX_BYTES, MAX_SECONDS, MAX_PIECES, ACCEPT, LIST_KEY, pieceKey, soundOf, fileOf, newId, list, toBase64, fromBase64, pieces, shortName, trimmed, fromPicked };
})();
