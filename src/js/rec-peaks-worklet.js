/**
 * AudioWorklet für die Aufnahme (läuft im Audio-Thread):
 *  - Min/Max je 64 Samples für jede Eingangsspur → hochaufgelöste Live-Vorschau
 *  - optional die Rohsamples aller Kanäle (Mehrspur-Aufnahme: sampelgenau synchron)
 *
 * processorOptions: { channels: 1..32, capture: boolean }
 * Steuer-Nachrichten: "start" (ab jetzt erfassen), "flush" (Rest senden, antwortet {flushed:true})
 * (Eigene Datei, wird per audioWorklet.addModule geladen – kein ES-Import.)
 */
const BUCKET = 64;
const BATCH = 32;          // Buckets pro Nachricht (= 2048 Samples)
const CAP = BATCH + 8;     // Reserve, weil erst nach jedem Render-Quantum gesendet wird

class PcRecPeaks extends AudioWorkletProcessor {
    constructor(options) {
        super();
        const o = (options && options.processorOptions) || {};
        this.C = Math.max(1, Math.min(32, o.channels || 2));
        this.capture = !!o.capture;
        this.active = false;
        this.min = [];
        this.max = [];
        this.pcm = [];
        for (let c = 0; c < this.C; c++) {
            this.min.push(new Float32Array(CAP));
            this.max.push(new Float32Array(CAP));
            if (this.capture) this.pcm.push(new Float32Array(CAP * BUCKET));
        }
        this.curMin = new Float32Array(this.C).fill(1);
        this.curMax = new Float32Array(this.C).fill(-1);
        this.n = 0;
        this.fill = 0;
        this.pcmLen = 0;
        this.port.onmessage = e => {
            if (e.data === "start") {
                this.active = true;
                this.n = 0; this.fill = 0; this.pcmLen = 0;
                this.curMin.fill(1); this.curMax.fill(-1);
            } else if (e.data === "flush") {
                this.flush(true);
                this.active = false;
                this.port.postMessage({ flushed: true });
            }
        };
    }

    flush(includePartial) {
        // angefangenen Bucket beim Stopp mitnehmen
        if (includePartial && this.fill > 0) {
            for (let c = 0; c < this.C; c++) { this.min[c][this.n] = this.curMin[c]; this.max[c][this.n] = this.curMax[c]; }
            this.n++;
            this.fill = 0;
        }
        if (!this.n && !this.pcmLen) return;
        const mins = [], maxs = [], pcm = [], transfer = [];
        for (let c = 0; c < this.C; c++) {
            const a = this.min[c].slice(0, this.n), b = this.max[c].slice(0, this.n);
            mins.push(a); maxs.push(b); transfer.push(a.buffer, b.buffer);
            if (this.capture) { const p = this.pcm[c].slice(0, this.pcmLen); pcm.push(p); transfer.push(p.buffer); }
        }
        this.port.postMessage({ mins, maxs, n: this.n, pcm: this.capture ? pcm : null }, transfer);
        this.n = 0;
        this.pcmLen = 0;
    }

    process(inputs) {
        if (!this.active) return true;
        const input = inputs[0];
        if (!input || input.length === 0) return true;
        const len = input[0].length;
        const C = this.C;
        if (this.capture) {
            for (let c = 0; c < C; c++) {
                const src = input[c];
                if (src) this.pcm[c].set(src, this.pcmLen);
                else this.pcm[c].fill(0, this.pcmLen, this.pcmLen + len);
            }
            this.pcmLen += len;
        }
        for (let i = 0; i < len; i++) {
            for (let c = 0; c < C; c++) {
                const src = input[c];
                const v = src ? src[i] : 0;
                if (v < this.curMin[c]) this.curMin[c] = v;
                if (v > this.curMax[c]) this.curMax[c] = v;
            }
            if (++this.fill === BUCKET) {
                for (let c = 0; c < C; c++) {
                    this.min[c][this.n] = this.curMin[c];
                    this.max[c][this.n] = this.curMax[c];
                    this.curMin[c] = 1;
                    this.curMax[c] = -1;
                }
                this.fill = 0;
                this.n++;
            }
        }
        if (this.n >= BATCH) this.flush(false);
        return true;
    }
}

registerProcessor("pc-rec-peaks", PcRecPeaks);
