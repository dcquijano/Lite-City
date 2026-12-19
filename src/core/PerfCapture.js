/**
 * Captures steady-play performance metrics separately from startup load time and exports
 * one compact JSON report per run for cross-device / preset comparisons.
 */
export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

export class PerfCapture {
  constructor() {
    this.bootStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.startupMs = null;
    this.capturing = false;
    this.label = 'harbor-route';
    this.preset = 'medium';
    this.rendererName = 'unknown';
    this.captureStartMs = 0;
    this.frameMs = [];
    this.sums = null;
    this.peakHeapMB = null;
    this.lastResolution = { width: 0, height: 0, dpr: 1, dynResPct: 100 };
    this.lastReport = null;
  }

  markStartupComplete(nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    if (this.startupMs == null) {
      this.startupMs = Math.max(0, Math.round(nowMs - this.bootStartMs));
    }
    return this.startupMs;
  }

  start({ label = 'harbor-route', preset = 'medium', rendererName = 'webgl' } = {}) {
    this.capturing = true;
    this.label = label;
    this.preset = preset;
    this.rendererName = rendererName;
    this.captureStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.frameMs = [];
    this.peakHeapMB = null;
    this.sums = {
      calls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      loadedObjects: 0,
      traffic: 0,
      peds: 0,
      fx: 0,
    };
  }

  recordSample({
    frameMs,
    calls = 0,
    triangles = 0,
    geometries = 0,
    textures = 0,
    loadedObjects = geometries + textures,
    trafficActive = 0,
    pedsActive = 0,
    fxActive = 0,
    width = 0,
    height = 0,
    dpr = 1,
    dynResPct = 100,
    heapBytes = (typeof performance !== 'undefined' && performance.memory?.usedJSHeapSize) || null,
  }) {
    if (!this.capturing) return;
    if (typeof frameMs === 'number' && Number.isFinite(frameMs) && frameMs > 0 && frameMs < 1000) {
      this.frameMs.push(frameMs);
    }
    this.sums.calls += calls;
    this.sums.triangles += triangles;
    this.sums.geometries += geometries;
    this.sums.textures += textures;
    this.sums.loadedObjects += loadedObjects;
    this.sums.traffic += trafficActive;
    this.sums.peds += pedsActive;
    this.sums.fx += fxActive;
    this.lastResolution = { width, height, dpr, dynResPct };
    if (typeof heapBytes === 'number' && Number.isFinite(heapBytes) && heapBytes > 0) {
      const mb = heapBytes / (1024 * 1024);
      this.peakHeapMB = this.peakHeapMB == null ? mb : Math.max(this.peakHeapMB, mb);
    }
  }

  stop() {
    if (!this.capturing) return this.lastReport;
    this.capturing = false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const n = this.frameMs.length;
    const sorted = [...this.frameMs].sort((a, b) => a - b);
    const avg = (k) => (n > 0 ? Math.round((this.sums[k] / n) * 10) / 10 : 0);

    const missing = [];
    if (this.peakHeapMB == null) missing.push('jsHeapMemory');
    if (this.startupMs == null) missing.push('startupMs');
    if (!this.lastResolution.width || !this.lastResolution.height) missing.push('resolution');

    const nav = typeof navigator !== 'undefined' ? navigator : null;
    this.lastReport = {
      schema: 1,
      label: this.label,
      capturedAtIso: new Date().toISOString(),
      platform: {
        userAgent: nav?.userAgent || 'node',
        deviceMemoryGB: nav?.deviceMemory ?? null,
        hardwareConcurrency: nav?.hardwareConcurrency ?? null,
        renderer: this.rendererName,
      },
      preset: this.preset,
      startupMs: this.startupMs,
      sampleCount: n,
      durationSec: Math.round(((now - this.captureStartMs) / 1000) * 10) / 10,
      frameTimeMs: {
        median: Math.round(percentile(sorted, 0.5) * 100) / 100,
        p95: Math.round(percentile(sorted, 0.95) * 100) / 100,
        worstHitch: Math.round((sorted.length ? sorted[sorted.length - 1] : 0) * 100) / 100,
      },
      averages: {
        drawCalls: avg('calls'),
        triangles: avg('triangles'),
        loadedGeometries: avg('geometries'),
        loadedTextures: avg('textures'),
        loadedObjects: avg('loadedObjects'),
        trafficActive: avg('traffic'),
        pedsActive: avg('peds'),
        fxActive: avg('fx'),
      },
      resolution: { ...this.lastResolution },
      memory: {
        supported: this.peakHeapMB != null,
        peakUsedHeapMB: this.peakHeapMB != null ? Math.round(this.peakHeapMB * 100) / 100 : null,
      },
      missingMeasurements: missing,
    };
    return this.lastReport;
  }

  exportJSON() {
    const report = this.capturing ? this.stop() : this.lastReport;
    return report ? JSON.stringify(report, null, 2) : null;
  }
}
