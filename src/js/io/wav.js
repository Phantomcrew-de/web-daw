/**
 * WAV-Encoder (16-bit PCM), blockweise.
 *
 * Vorher: ein einziger ArrayBuffer für die komplette Datei + DataView.setInt16 pro Sample
 * (1 h Stereo ≈ 690 MB am Stück, sehr langsam). Jetzt: 1-MB-Blöcke als Blob-Teile –
 * Browser können diese auslagern, und die Konvertierung ist ein Vielfaches schneller.
 */

const MAX_WAV_BYTES = 0xFFFFFFFF - 44;

export function wavHeader(numChannels, sampleRate, numFrames) {
    const blockAlign = numChannels * 2;
    const dataSize = numFrames * blockAlign;
    const h = new DataView(new ArrayBuffer(44));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF");
    h.setUint32(4, 36 + dataSize, true);
    str(8, "WAVE");
    str(12, "fmt ");
    h.setUint32(16, 16, true);
    h.setUint16(20, 1, true);
    h.setUint16(22, numChannels, true);
    h.setUint32(24, sampleRate, true);
    h.setUint32(28, sampleRate * blockAlign, true);
    h.setUint16(32, blockAlign, true);
    h.setUint16(34, 16, true);
    str(36, "data");
    h.setUint32(40, dataSize, true);
    return h.buffer;
}

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** Float32-Kanäle → Int16 interleaved, Bereich [start, end) */
export function encodePcm16(channels, start, end) {
    const nc = channels.length;
    const frames = end - start;
    const out = new Int16Array(frames * nc);
    let o = 0;
    for (let i = start; i < end; i++) {
        for (let c = 0; c < nc; c++) {
            let s = channels[c][i];
            s = s > 1 ? 1 : (s < -1 ? -1 : (s || 0));
            out[o++] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }
    }
    if (!LITTLE_ENDIAN) {
        const v = new DataView(out.buffer);
        for (let i = 0; i < out.length; i++) v.setInt16(i * 2, out[i], true);
    }
    return out;
}

/**
 * @param {Float32Array[]} channels
 * @param {number} sampleRate
 * @param {(p:number)=>void} [onProgress]
 * @returns {Promise<Blob>}
 */
export async function encodeWav(channels, sampleRate, onProgress) {
    const nc = channels.length;
    const frames = channels[0] ? channels[0].length : 0;
    if (frames * nc * 2 > MAX_WAV_BYTES) {
        throw new Error("Die WAV-Datei wäre größer als 4 GB (Grenze des WAV-Formats). Bitte kürzer exportieren oder MP3 wählen.");
    }
    const parts = [wavHeader(nc, sampleRate, frames)];
    const CHUNK = 262144; // Frames pro Block
    for (let s = 0; s < frames; s += CHUNK) {
        const e = Math.min(frames, s + CHUNK);
        parts.push(encodePcm16(channels, s, e));
        if (onProgress) onProgress(e / frames);
        if (((s / CHUNK) & 7) === 7) await new Promise(r => setTimeout(r, 0));
    }
    return new Blob(parts, { type: "audio/wav" });
}

/** AudioBuffer (oder kompatibles Objekt) → WAV-Blob */
export function encodeAudioBufferWav(buffer, onProgress) {
    const ch = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) ch.push(buffer.getChannelData(c));
    return encodeWav(ch, buffer.sampleRate, onProgress);
}
