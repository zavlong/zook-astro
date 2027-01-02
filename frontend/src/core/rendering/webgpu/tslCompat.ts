/**
 * Zook Astro — Typed TSL Helper Wrappers for `three@0.188` (`@types/three@0.188`)
 *
 * `@types/three@0.188` returns untyped `Node<unknown>` / `MaterialReferenceNode`
 * from `materialReference`, `wgslFn`, `mat4.element`, and `referenceBuffer.element`
 * even though runtime `three/tsl` returns full typed TSL nodes. These zero-overhead
 * passthrough helpers restore exact compile-time `Node<T>` typing with zero runtime
 * behavioral changes.
 */

import { materialReference, wgslFn } from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';
import type TextureNode from 'three/src/nodes/accessors/TextureNode.js';
import type ReferenceNode from 'three/src/nodes/accessors/ReferenceNode.js';
import type { CodeNodeInclude } from 'three/src/nodes/code/CodeNode.js';

export type MaterialRefNodeMap = {
  float: Node<'float'>;
  int: Node<'int'>;
  uint: Node<'uint'>;
  bool: Node<'bool'>;
  vec2: Node<'vec2'>;
  vec3: Node<'vec3'>;
  vec4: Node<'vec4'>;
  color: Node<'vec3'>;
  mat3: Node<'mat3'>;
  mat4: Node<'mat4'>;
  texture: TextureNode;
};

export function matRef<K extends keyof MaterialRefNodeMap>(
  name: string,
  type: K
): MaterialRefNodeMap[K] {
  return materialReference(name, type) as unknown as MaterialRefNodeMap[K];
}

export type WgslReturnType = 'float' | 'int' | 'uint' | 'bool' | 'vec2' | 'vec3' | 'vec4';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TypedWgslFn<R extends WgslReturnType> = (params: Record<string, any>) => Node<R>;

export function typedWgslFn<R extends WgslReturnType>(
  code: string,
  includes?: CodeNodeInclude[]
): TypedWgslFn<R> {
  return wgslFn(code, includes) as unknown as TypedWgslFn<R>;
}

export function mat4Element(
  mat: Node<'mat4'>,
  col: number,
  row: number
): Node<'float'> {
  const m = mat as unknown as {
    element: (c: number) => { element: (r: number) => Node<'float'> };
  };
  return m.element(col).element(row);
}

export function refBufferElement<TNodeType extends string>(
  buf: ReferenceNode<TNodeType, unknown>,
  index: Node<'uint'> | Node<'int'> | number
): Node<TNodeType> {
  const b = buf as unknown as {
    element: (i: Node<'uint'> | Node<'int'> | number) => Node<TNodeType>;
  };
  return b.element(index);
}
