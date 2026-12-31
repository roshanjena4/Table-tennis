/**
 * Converts Microsoft Rocketbox avatars (MIT) from FBX/TGA into compressed GLB.
 *
 *   node tools/convert-characters.mjs <folder-with-downloaded-rocketbox-files>
 *
 * Output: public/models/{player,opponent}.glb with the mocap clips
 * idle / victory / defeat / miss baked in.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

// Minimal browser shims needed by FBXLoader / GLTFExporter.
globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v) {} }) };
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); });
  }
};
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');

const src = process.argv[2];
if (!src) throw new Error('Usage: node tools/convert-characters.mjs <source-folder>');
const out = path.resolve('public/models');
fs.mkdirSync(out, { recursive: true });

const CHARACTERS = [
  { out: 'player', fbx: 'Sports_Male_04.fbx', tex: 'm026', sex: 'm' },
  { out: 'opponent', fbx: 'Male_Adult_10.fbx', tex: 'm024', sex: 'm' },
];
const CLIPS = {
  idle: 'idle_breathe_01',
  victory: 'cheer_01',
  defeat: 'gestic_listen_sad_01',
  miss: 'gestic_listen_deny_01',
};
const BODY = /^Bip01(_(Pelvis|Spine\d?|Neck|Head|[LR]_(Clavicle|UpperArm|Forearm|Hand|Finger\d+|Thigh|Calf|Foot|Toe0)))?$/;

const parse = (file) => {
  const b = fs.readFileSync(path.join(src, file));
  return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
};

/** Uncompressed 24/32-bit TGA -> sharp image. */
function tga(file) {
  const b = fs.readFileSync(path.join(src, file));
  const w = b.readUInt16LE(12), h = b.readUInt16LE(14), ch = b[16] / 8, top = (b[17] & 0x20) !== 0;
  if (b[2] !== 2) throw new Error(`${file}: only uncompressed TGA is supported`);
  const px = Buffer.alloc(w * h * ch);
  let p = 18 + b[0];
  for (let y = 0; y < h; y++) {
    let q = (top ? y : h - 1 - y) * w * ch;
    for (let x = 0; x < w; x++, p += ch, q += ch) {
      px[q] = b[p + 2]; px[q + 1] = b[p + 1]; px[q + 2] = b[p];
      if (ch === 4) px[q + 3] = b[p + 3];
    }
  }
  return sharp(px, { raw: { width: w, height: h, channels: ch } });
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

for (const c of CHARACTERS) {
  const root = parse(c.fbx);
  root.children.filter((o) => o.isLight).forEach((o) => o.removeFromParent());
  const clips = Object.entries(CLIPS).map(([name, file]) => {
    const clip = parse(`${c.sex}_${file}.max.fbx`).animations[0];
    clip.name = name;
    clip.tracks = clip.tracks.filter((t) => {
      const [node, prop] = t.name.split('.');
      return BODY.test(node) && (prop === 'quaternion' || (node === 'Bip01' && prop === 'position'));
    });
    return clip;
  });
  root.traverse((o) => {
    if (o.isMesh) {
      // FBX has the texture origin at the bottom, glTF at the top.
      const uv = o.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      o.material = [].concat(o.material).map((m) => new THREE.MeshStandardMaterial({ name: m.name, roughness: 0.8 }));
    }
  });
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: false });
  /** @type {Document} */
  const doc = await io.readBinary(new Uint8Array(glb));

  const textures = {};
  const addTexture = async (name, img) => {
    textures[name] = doc.createTexture(name).setMimeType('image/webp')
      .setImage(new Uint8Array(await img.webp({ quality: 84 }).toBuffer()));
  };
  await Promise.all(['body', 'head'].flatMap((part) => [
    addTexture(`${part}_color`, tga(`${c.tex}_${part}_color.tga`).resize(1024)),
    addTexture(`${part}_normal`, tga(`${c.tex}_${part}_normal.tga`).resize(1024)),
  ]));
  if (fs.existsSync(path.join(src, `${c.tex}_opacity_color.tga`))) {
    await addTexture('opacity_color', tga(`${c.tex}_opacity_color.tga`).resize(1024));
  }
  for (const m of doc.getRoot().listMaterials()) {
    const part = m.getName().split('_').pop();
    m.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(textures[`${part}_color`] ?? null)
      .setNormalTexture(textures[`${part}_normal`] ?? null).setMetallicFactor(0)
      .setRoughnessFactor(part === 'head' ? 0.62 : 0.78);
    if (part === 'opacity') m.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true);
  }
  await doc.transform(weld(), resample({ tolerance: 1e-4 }), dedup(), prune({ keepLeaves: true }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const bin = await io.writeBinary(doc);
  fs.writeFileSync(path.join(out, `${c.out}.glb`), bin);
  console.log(`${c.out}.glb ${(bin.length / 1e6).toFixed(2)} MB; clips:`,
    clips.map((k) => `${k.name} ${k.duration.toFixed(1)}s`).join(', '));
}
