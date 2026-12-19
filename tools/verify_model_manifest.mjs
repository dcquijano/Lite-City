import fs from 'node:fs';
import path from 'node:path';

/**
 * Parses a binary glTF (.glb) JSON chunk and verifies that every expected node name
 * and material name declared in public/assets/models/manifest.json is present.
 */
export function readGlbMetadata(glbPath) {
  const buf = fs.readFileSync(glbPath);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`Invalid glTF header in ${glbPath}`);
  }
  const chunkLen = buf.readUInt32LE(12);
  const jsonStr = buf.toString('utf8', 20, 20 + chunkLen);
  const gltf = JSON.parse(jsonStr);
  return {
    bytes: buf.length,
    nodes: new Set((gltf.nodes || []).map((n) => n.name).filter(Boolean)),
    materials: new Set((gltf.materials || []).map((m) => m.name).filter(Boolean)),
  };
}

export function verifyModelManifest(rootDir = path.resolve(import.meta.dirname, '..')) {
  const modelsDir = path.join(rootDir, 'public', 'assets', 'models');
  const manifest = JSON.parse(fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf8'));
  const results = [];
  for (const [file, spec] of Object.entries(manifest.models)) {
    const glbPath = path.join(modelsDir, file);
    const pyPath = path.join(rootDir, spec.sourceScript);
    const blendPath = path.join(rootDir, spec.blendTarget);
    if (!fs.existsSync(pyPath)) throw new Error(`Missing Blender script: ${spec.sourceScript}`);
    if (!fs.existsSync(blendPath)) throw new Error(`Missing Blender source: ${spec.blendTarget}`);
    if (!fs.existsSync(glbPath)) throw new Error(`Missing runtime GLB: ${file}`);
    const meta = readGlbMetadata(glbPath);
    const missingNodes = spec.movingParts.filter((n) => !meta.nodes.has(n));
    const missingMats = spec.materials.filter((m) => !meta.materials.has(m));
    results.push({
      file,
      bytes: meta.bytes,
      nodeCount: meta.nodes.size,
      materialCount: meta.materials.size,
      missingNodes,
      missingMats,
    });
  }
  return results;
}
