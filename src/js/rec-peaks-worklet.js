/**
 * AudioWorklet: Min/Max je 64 Samples für die Aufnahme-Vorschau.
 * Läuft im Audio-Thread, sendet ca. alle 2048 Samples ein Paket an den Haupt-Thread.
 * (Eigene Datei, wird per audioWorklet.addModule geladen – kein ES-Import.)
 */
const BUCKET = 64;
const BATCH = 32; // Buckets pro Nachricht

class PcRecPeaks extends AudioWorkletProcessor {
    constructor() {
        super();
        this.min = [new Float32Array(BATCH), new Float32Array(BATCH)];
        this.max = [new Float32Array(BATCH), new Float32Array(BATCH)];
        this.n = 0;          // fertige Buckets im Paket
        this.fill = 0;       // Samples im aktuellen Bucket
        this.curMin = [1, 1];
        this.curMax = [-1, -1];
    }

    flush() {
        if (!this.n) return;
        const mins = [this.min[0].slice(0, this.n), this.min[1].slice(0, this.n)];
        const maxs = [this.max[0].slice(0, this.n), this.max[1].slice(0, this.n)];
        this.port.postMessage({ mins, maxs, n: this.n });
        this.n = 0;
    }

    process(inputs) {
        const input = inputs[0];
        if (!input || input.length === 0) return true;
        const L = input[0];
        const R = input[1] || input[0];
        for (let i = 0; i < L.length; i++) {
            const l = L[i], r = R[i];
            if (l < this.curMin[0]) this.curMin[0] = l;
            if (l > this.curMax[0]) this.curMax[0] = l;
            if (r < this.curMin[1]) this.curMin[1] = r;
            if (r > this.curMax[1]) this.curMax[1] = r;
            if (++this.fill === BUCKET) {
                this.min[0][this.n] = this.curMin[0]; this.max[0][this.n] = this.curMax[0];
                this.min[1][this.n] = this.curMin[1]; this.max[1][this.n] = this.curMax[1];
                this.curMin[0] = this.curMin[1] = 1;
                this.curMax[0] = this.curMax[1] = -1;
                this.fill = 0;
                if (++this.n === BATCH) this.flush();
            }
        }
        return true;
    }
}

registerProcessor("pc-rec-peaks", PcRecPeaks);
