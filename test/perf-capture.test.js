import test from 'node:test';
import assert from 'node:assert/strict';
import { PerfCapture } from '../src/core/PerfCapture.js';

test('PerfCapture separates startup from steady play, computes median/p95/worstHitch, and exports JSON', () => {
  const cap = new PerfCapture();
  cap.bootStartMs = 100;
  const startup = cap.markStartupComplete(2540);
  assert.equal(startup, 2440);

  cap.start({ label: 'harbor-route', preset: 'high', rendererName: 'webgl2' });
  const samples = [6.5, 7.0, 7.2, 7.4, 7.8, 8.1, 8.5, 9.0, 12.4, 19.6];
  for (const ms of samples) {
    cap.recordSample({
      frameMs: ms,
      calls: 110,
      triangles: 48000,
      geometries: 84,
      textures: 22,
      loadedObjects: 130,
      trafficActive: 14,
      pedsActive: 18,
      fxActive: 6,
      width: 1280,
      height: 720,
      dpr: 1,
      dynResPct: 100,
      heapBytes: 138 * 1024 * 1024,
    });
  }

  const report = cap.stop();
  assert.equal(report.startupMs, 2440);
  assert.equal(report.sampleCount, 10);
  assert.equal(report.preset, 'high');
  assert.equal(report.frameTimeMs.median, 8.1);
  assert.equal(report.frameTimeMs.p95, 19.6);
  assert.equal(report.frameTimeMs.worstHitch, 19.6);
  assert.equal(report.averages.drawCalls, 110);
  assert.equal(report.averages.loadedObjects, 130);
  assert.equal(report.averages.trafficActive, 14);
  assert.equal(report.averages.pedsActive, 18);
  assert.equal(report.resolution.width, 1280);
  assert.equal(report.memory.supported, true);
  assert.equal(report.memory.peakUsedHeapMB, 138);
  assert.deepEqual(report.missingMeasurements, []);

  const json = cap.exportJSON();
  const parsed = JSON.parse(json);
  assert.equal(parsed.label, 'harbor-route');
});

test('PerfCapture flags missing platform memory measurement cleanly when heap API is absent', () => {
  const cap = new PerfCapture();
  cap.start({ label: 'mobile-check', preset: 'low', rendererName: 'webgl2' });
  cap.recordSample({ frameMs: 22.5, width: 844, height: 390, heapBytes: null });
  const report = cap.stop();
  assert.equal(report.memory.supported, false);
  assert.equal(report.memory.peakUsedHeapMB, null);
  assert.ok(report.missingMeasurements.includes('jsHeapMemory'));
  assert.ok(report.missingMeasurements.includes('startupMs'));
});
