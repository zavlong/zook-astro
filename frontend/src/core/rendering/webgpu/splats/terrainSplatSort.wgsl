// Zook Astro — GPU Bitonic Merge Sort for Ground Volumetric Gaussian Splats (WGSL)
//
// Sorts `SortEntry { key, index }` in DESCENDING order of `key` so the farthest
// splats render FIRST and the nearest render LAST (back-to-front painter's order
// for premultiplied alpha). Unused tail entries carry `key = 0u` so they sink
// strictly past `[0 .. activeCount - 1]` and are never drawn.

struct SortEntry {
  key: u32,
  index: u32,
};

struct SortParams {
  // .x = sortN (power of 2), .y = k (merge block size), .z = j (compare stride), .w = unused
  dims: vec4<u32>,
};

@group(0) @binding(0) var<uniform> sp: SortParams;
@group(0) @binding(1) var<storage, read_write> entries: array<SortEntry>;

const LOCAL_WG: u32 = 256u;
const LOCAL_TILE: u32 = 512u;
var<workgroup> tile: array<SortEntry, 512>;

// Phase A: Full shared-memory bitonic sort for k = 2..512 within each 512-entry tile.
@compute @workgroup_size(256, 1, 1)
fn cs_bitonic_local_init(
  @builtin(workgroup_id) wg: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let base = wg.x * LOCAL_TILE;
  let i0 = lid.x;
  let i1 = lid.x + LOCAL_WG;
  let n = sp.dims.x;

  if (base + i0 < n) {
    tile[i0] = entries[base + i0];
  } else {
    tile[i0] = SortEntry(0u, 0u);
  }
  if (base + i1 < n) {
    tile[i1] = entries[base + i1];
  } else {
    tile[i1] = SortEntry(0u, 0u);
  }
  workgroupBarrier();

  for (var k: u32 = 2u; k <= LOCAL_TILE; k = k << 1u) {
    for (var j: u32 = k >> 1u; j > 0u; j = j >> 1u) {
      let ixj = i0;
      let pos = ((ixj / j) * (j << 1u)) + (ixj % j);
      let partner = pos ^ j;
      if (partner < LOCAL_TILE) {
        let globalIdx = base + pos;
        // Global descending bitonic order: alternating ascending/descending blocks of size k.
        let wantDesc = (globalIdx & k) == 0u;
        let a = tile[pos];
        let b = tile[partner];
        let swap = select(a.key > b.key, a.key < b.key, wantDesc);
        if (swap) {
          tile[pos] = b;
          tile[partner] = a;
        }
      }
      workgroupBarrier();
    }
  }

  if (base + i0 < n) {
    entries[base + i0] = tile[i0];
  }
  if (base + i1 < n) {
    entries[base + i1] = tile[i1];
  }
}

// Phase B: Single global compare-and-swap stage for stride j >= 512.
@compute @workgroup_size(256, 1, 1)
fn cs_bitonic_global_step(@builtin(global_invocation_id) gid: vec3<u32>) {
  let n = sp.dims.x;
  let k = sp.dims.y;
  let j = sp.dims.z;
  let pairCount = n >> 1u;
  if (gid.x >= pairCount) {
    return;
  }

  let block = gid.x / j;
  let offset = gid.x % j;
  let pos = block * (j << 1u) + offset;
  let partner = pos + j;
  if (partner >= n) {
    return;
  }

  let wantDesc = (pos & k) == 0u;
  let a = entries[pos];
  let b = entries[partner];
  let swap = select(a.key > b.key, a.key < b.key, wantDesc);
  if (swap) {
    entries[pos] = b;
    entries[partner] = a;
  }
}

// Phase C: Shared-memory finishing merge for j = 256..1 within each 512-entry tile.
@compute @workgroup_size(256, 1, 1)
fn cs_bitonic_local_merge(
  @builtin(workgroup_id) wg: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let base = wg.x * LOCAL_TILE;
  let i0 = lid.x;
  let i1 = lid.x + LOCAL_WG;
  let n = sp.dims.x;
  let k = sp.dims.y;

  if (base + i0 < n) {
    tile[i0] = entries[base + i0];
  } else {
    tile[i0] = SortEntry(0u, 0u);
  }
  if (base + i1 < n) {
    tile[i1] = entries[base + i1];
  } else {
    tile[i1] = SortEntry(0u, 0u);
  }
  workgroupBarrier();

  for (var j: u32 = LOCAL_WG; j > 0u; j = j >> 1u) {
    let pos = ((i0 / j) * (j << 1u)) + (i0 % j);
    let partner = pos + j;
    if (partner < LOCAL_TILE) {
      let globalIdx = base + pos;
      let wantDesc = (globalIdx & k) == 0u;
      let a = tile[pos];
      let b = tile[partner];
      let swap = select(a.key > b.key, a.key < b.key, wantDesc);
      if (swap) {
        tile[pos] = b;
        tile[partner] = a;
      }
    }
    workgroupBarrier();
  }

  if (base + i0 < n) {
    entries[base + i0] = tile[i0];
  }
  if (base + i1 < n) {
    entries[base + i1] = tile[i1];
  }
}
