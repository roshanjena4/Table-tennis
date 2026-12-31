import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Side } from '../config';
import { Character } from './Character';

const HEIGHT: Record<Side, number> = { player: 1.82, opponent: 1.8 };

/** Loads both rigged humans (Microsoft Rocketbox, MIT). */
export async function loadCharacters(onProgress: (fraction: number) => void): Promise<Record<Side, Character>> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const progress: Record<Side, number> = { player: 0, opponent: 0 };
  const load = async (side: Side): Promise<Character> => {
    const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${side}.glb`, (e) => {
      if (e.total > 0) progress[side] = e.loaded / e.total;
      onProgress((progress.player + progress.opponent) / 2);
    });
    return new Character(side, gltf.scene, gltf.animations, HEIGHT[side]);
  };
  const [player, opponent] = await Promise.all([load('player'), load('opponent')]);
  return { player, opponent };
}
