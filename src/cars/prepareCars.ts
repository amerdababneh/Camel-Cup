import type { BufferGeometry } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { prebaked } from '../assets/generatedCache';
import { plainShape, shapeOf, type PlainShape } from '../assets/plainShape';
import { buildVariant, buildWheel, type CarVariant, type VariantName } from './CarModels';

// Bump when changing the shape of a car, then run tools/bake-models.cjs.
export const CAR_VERSION = '1';

type PlainCar = Omit<CarVariant, 'body'> & { body: PlainShape };
export interface PlainCars {
  variants: Record<VariantName, PlainCar>;
  wheel: PlainShape;
}
export interface Cars {
  variants: Record<VariantName, CarVariant>;
  wheel: BufferGeometry;
}

/** `shape` is given each finished shape, with the corners its triangles share kept once. */
export function makeCars(shape: (geo: BufferGeometry) => PlainShape = plainShape): PlainCars {
  const car = (name: VariantName): PlainCar => {
    const { body, ...facts } = buildVariant(name);
    return { ...facts, body: shape(mergeVertices(body)) };
  };
  return { variants: { suv: car('suv'), pickup: car('pickup') }, wheel: shape(mergeVertices(buildWheel())) };
}

/** The cars come ready-made; `simple` ones have fewer triangles, for slow phones. */
export async function prepareCars(simple: boolean): Promise<Cars> {
  const { variants, wheel } = await prebaked(simple ? 'cars-low/shapes' : 'cars/shapes', CAR_VERSION, async () => makeCars());
  const car = (c: PlainCar): CarVariant => ({ ...c, body: shapeOf(c.body) });
  return { variants: { suv: car(variants.suv), pickup: car(variants.pickup) }, wheel: shapeOf(wheel) };
}
