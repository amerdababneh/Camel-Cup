import { BufferAttribute, BufferGeometry, type TypedArray } from 'three';

/** A shape as plain data, the way it is kept in the prepared files (see pack.ts) and in this device's store. */
export interface PlainShape {
  index?: TypedArray;
  attributes: (readonly [name: string, { array: TypedArray; itemSize: number; normalized: boolean }])[];
}

export function plainShape(geo: BufferGeometry): PlainShape {
  return {
    index: geo.index?.array,
    attributes: Object.entries(geo.attributes).map(([name, attr]) => {
      const { array, itemSize, normalized } = 'isInterleavedBufferAttribute' in attr ? attr.clone() : attr;
      return [name, { array, itemSize, normalized }] as const;
    }),
  };
}

export function shapeOf({ attributes, index }: PlainShape): BufferGeometry {
  const geo = new BufferGeometry();
  for (const [name, { array, itemSize, normalized }] of attributes) geo.setAttribute(name, new BufferAttribute(array, itemSize, normalized));
  if (index) geo.setIndex(new BufferAttribute(index, 1));
  return geo;
}
