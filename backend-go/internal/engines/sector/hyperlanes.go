package sector

import (
	"fmt"
	"math"
	"sort"
)

// DistToSegmentSq returns the squared perpendicular distance from (px, py) to segment (x1, y1)-(x2, y2).
func DistToSegmentSq(px, py, x1, y1, x2, y2 float64) float64 {
	l2 := (x2-x1)*(x2-x1) + (y2-y1)*(y2-y1)
	if l2 == 0 {
		return (px-x1)*(px-x1) + (py-y1)*(py-y1)
	}
	t := ((px-x1)*(x2-x1) + (py-y1)*(y2-y1)) / l2
	t = Clamp(t, 0, 1)
	projX := x1 + t*(x2-x1)
	projY := y1 + t*(y2-y1)
	return (px-projX)*(px-projX) + (py-projY)*(py-projY)
}

// CCW computes the 2D counter-clockwise orientation determinant.
func CCW(x1, y1, x2, y2, x3, y3 float64) float64 {
	return (y3-y1)*(x2-x1) - (y2-y1)*(x3-x1)
}

// DoSegmentsCross returns true if segment (x1,y1)-(x2,y2) strictly intersects (x3,y3)-(x4,y4).
func DoSegmentsCross(x1, y1, x2, y2, x3, y3, x4, y4 float64) bool {
	if math.Max(x1, x2) < math.Min(x3, x4) ||
		math.Min(x1, x2) > math.Max(x3, x4) ||
		math.Max(y1, y2) < math.Min(y3, y4) ||
		math.Min(y1, y2) > math.Max(y3, y4) {
		return false
	}
	d1 := CCW(x1, y1, x2, y2, x3, y3)
	d2 := CCW(x1, y1, x2, y2, x4, y4)
	d3 := CCW(x3, y3, x4, y4, x1, y1)
	d4 := CCW(x3, y3, x4, y4, x2, y2)
	return ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
		((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4))
}

// ProjectPointToSegment projects (px, py) onto segment (x1, y1)-(x2, y2) with t clamped to [0.08, 0.92].
func ProjectPointToSegment(px, py, x1, y1, x2, y2 float64) (float64, float64, float64) {
	dx := x2 - x1
	dy := y2 - y1
	l2 := dx*dx + dy*dy
	if l2 == 0 {
		return x1, y1, math.Hypot(px-x1, py-y1)
	}
	t := Clamp(((px-x1)*dx+(py-y1)*dy)/l2, 0.08, 0.92)
	projX := JSRound(x1 + t*dx)
	projY := JSRound(y1 + t*dy)
	return projX, projY, math.Hypot(px-projX, py-projY)
}

// DistToSegmentSq3D returns the squared distance from 3D point (px,py,pz) to 3D segment.
func DistToSegmentSq3D(px, py, pz, x1, y1, z1, x2, y2, z2 float64) float64 {
	vx := x2 - x1
	vy := y2 - y1
	vz := z2 - z1
	l2 := vx*vx + vy*vy + vz*vz
	if l2 == 0 {
		return (px-x1)*(px-x1) + (py-y1)*(py-y1) + (pz-z1)*(pz-z1)
	}
	t := Clamp(((px-x1)*vx+(py-y1)*vy+(pz-z1)*vz)/l2, 0, 1)
	dx := px - (x1 + t*vx)
	dy := py - (y1 + t*vy)
	dz := pz - (z1 + t*vz)
	return dx*dx + dy*dy + dz*dz
}

func sysZ(s SectorHexSystem) float64 {
	if s.Z == nil {
		return 0
	}
	return *s.Z
}

// GenerateProceduralHyperlanes mirrors generateProceduralHyperlanes in sectorHyperlanes.ts.
// Uses flat coordinate arrays, a 2D uniform spatial grid, packed uint64 edge keys, and
// insertion-sorted fixed neighbor buffers while preserving 100% deterministic parity.
func GenerateProceduralHyperlanes(systems []SectorHexSystem, hexVertices []Point2D) []SectorHyperlane {
	n := len(systems)
	if n < 2 {
		return []SectorHyperlane{}
	}

	xs := make([]float64, n)
	ys := make([]float64, n)
	zs := make([]float64, n)
	has3D := false
	minSX, maxSX := systems[0].X, systems[0].X
	minSY, maxSY := systems[0].Y, systems[0].Y
	uniqueIDs := true
	seenIDs := make(map[string]struct{}, n)

	for i := 0; i < n; i++ {
		s := &systems[i]
		x, y, z := s.X, s.Y, sysZ(*s)
		xs[i] = x
		ys[i] = y
		zs[i] = z
		if z > 1e-3 || z < -1e-3 {
			has3D = true
		}
		if x < minSX {
			minSX = x
		} else if x > maxSX {
			maxSX = x
		}
		if y < minSY {
			minSY = y
		} else if y > maxSY {
			maxSY = y
		}
		if uniqueIDs {
			if _, dup := seenIDs[s.ID]; dup {
				uniqueIDs = false
			} else {
				seenIDs[s.ID] = struct{}{}
			}
		}
	}

	kNeighbors := 4
	if has3D {
		kNeighbors = 6
	}

	// Build uniform 2D spatial grid for fast K-nearest, star clearance, Gabriel sphere, and edge crossing queries.
	spanX := math.Max(1.0, maxSX-minSX)
	spanY := math.Max(1.0, maxSY-minSY)
	cellSize := math.Max(40.0, math.Sqrt((spanX*spanY)/math.Max(1.0, float64(n)))*1.5)
	invCell := 1.0 / cellSize
	gridW := int(math.Floor(spanX*invCell)) + 1
	gridH := int(math.Floor(spanY*invCell)) + 1
	if gridW > 256 || gridH > 256 {
		cellSize = math.Max(spanX, spanY) / 255.0
		invCell = 1.0 / cellSize
		gridW = int(math.Floor(spanX*invCell)) + 1
		gridH = int(math.Floor(spanY*invCell)) + 1
	}
	gridCells := gridW * gridH

	cellOf := func(x, y float64) (int, int) {
		cx := int(math.Floor((x - minSX) * invCell))
		if cx < 0 {
			cx = 0
		} else if cx >= gridW {
			cx = gridW - 1
		}
		cy := int(math.Floor((y - minSY) * invCell))
		if cy < 0 {
			cy = 0
		} else if cy >= gridH {
			cy = gridH - 1
		}
		return cx, cy
	}

	// CSR / linked-list grid for systems (zero slice-of-slice allocs).
	sysHeads := make([]int, gridCells)
	for i := range sysHeads {
		sysHeads[i] = -1
	}
	sysNext := make([]int, n)
	for i := n - 1; i >= 0; i-- {
		cx, cy := cellOf(xs[i], ys[i])
		ci := cy*gridW + cx
		sysNext[i] = sysHeads[ci]
		sysHeads[ci] = i
	}

	type candidateEdge struct {
		idxA   int
		idxB   int
		distSq float64
		dist   float64
	}

	type neighbor struct {
		idx    int
		distSq float64
	}

	var candSeenU64 map[uint64]struct{}
	var candSeenStr map[string]struct{}
	if uniqueIDs {
		candSeenU64 = make(map[uint64]struct{}, n*kNeighbors)
	} else {
		candSeenStr = make(map[string]struct{}, n*kNeighbors)
	}
	candidateList := make([]candidateEdge, 0, n*kNeighbors)

	packEdge := func(a, b int) uint64 {
		if a < b {
			return (uint64(a) << 32) | uint64(b)
		}
		return (uint64(b) << 32) | uint64(a)
	}

	// 1. Connect each star to its K closest neighbors (exact tie-break matching ascending j + sort.SliceStable).
	var nb [6]neighbor
	maxRing := gridW
	if gridH > maxRing {
		maxRing = gridH
	}
	for i := 0; i < n; i++ {
		ax, ay, az := xs[i], ys[i], zs[i]
		icx, icy := cellOf(ax, ay)
		count := 0

		insertNeighbor := func(j int, dSq float64) {
			if count < kNeighbors {
				pos := count
				for pos > 0 && (dSq < nb[pos-1].distSq || (dSq == nb[pos-1].distSq && j < nb[pos-1].idx)) {
					nb[pos] = nb[pos-1]
					pos--
				}
				nb[pos] = neighbor{idx: j, distSq: dSq}
				count++
			} else {
				worst := nb[kNeighbors-1]
				if dSq < worst.distSq || (dSq == worst.distSq && j < worst.idx) {
					pos := kNeighbors - 1
					for pos > 0 && (dSq < nb[pos-1].distSq || (dSq == nb[pos-1].distSq && j < nb[pos-1].idx)) {
						nb[pos] = nb[pos-1]
						pos--
					}
					nb[pos] = neighbor{idx: j, distSq: dSq}
				}
			}
		}

		for r := 0; r <= maxRing; r++ {
			if count == kNeighbors && r > 0 {
				// Exact minimum possible 2D distance from (ax, ay) to any cell at Chebyshev ring >= r.
				leftX := minSX + float64(icx-r+1)*cellSize
				rightX := minSX + float64(icx+r)*cellSize
				botY := minSY + float64(icy-r+1)*cellSize
				topY := minSY + float64(icy+r)*cellSize
				minGap := math.Min(math.Min(ax-leftX, rightX-ax), math.Min(ay-botY, topY-ay))
				if minGap < 0 {
					minGap = 0
				}
				if minGap*minGap > nb[kNeighbors-1].distSq {
					break
				}
			}

			y0 := icy - r
			if y0 < 0 {
				y0 = 0
			}
			y1 := icy + r
			if y1 >= gridH {
				y1 = gridH - 1
			}
			x0 := icx - r
			if x0 < 0 {
				x0 = 0
			}
			x1 := icx + r
			if x1 >= gridW {
				x1 = gridW - 1
			}

			for cy := y0; cy <= y1; cy++ {
				rowOff := cy * gridW
				for cx := x0; cx <= x1; cx++ {
					if r > 0 && cy != icy-r && cy != icy+r && cx != icx-r && cx != icx+r {
						continue
					}
					for j := sysHeads[rowOff+cx]; j >= 0; j = sysNext[j] {
						if j == i {
							continue
						}
						dx := ax - xs[j]
						dy := ay - ys[j]
						dz := az - zs[j]
						insertNeighbor(j, dx*dx+dy*dy+dz*dz)
					}
				}
			}
		}

		idA := systems[i].ID
		for k := 0; k < count; k++ {
			j := nb[k].idx
			if uniqueIDs {
				ek := packEdge(i, j)
				if _, exists := candSeenU64[ek]; exists {
					continue
				}
				candSeenU64[ek] = struct{}{}
			} else {
				idB := systems[j].ID
				var idKey string
				if idA < idB {
					idKey = idA + "__" + idB
				} else {
					idKey = idB + "__" + idA
				}
				if _, exists := candSeenStr[idKey]; exists {
					continue
				}
				candSeenStr[idKey] = struct{}{}
			}
			candidateList = append(candidateList, candidateEdge{
				idxA:   i,
				idxB:   j,
				distSq: nb[k].distSq,
				dist:   math.Sqrt(nb[k].distSq),
			})
		}
	}

	// 2. Sort candidate edges ascending by distance (stable matching ES2019 Array.sort).
	sort.SliceStable(candidateList, func(a, b int) bool {
		return candidateList[a].dist < candidateList[b].dist
	})

	// Spatial grid for accepted edges (supports fast segment-crossing checks in Pass B, 2D planar, and Step 5).
	edgeBuckets := make([][]int, gridCells)
	edgeStamp := make([]uint32, 0, len(candidateList))
	var curStamp uint32

	insertEdgeGrid := func(edgeIdx int, x1, y1, x2, y2 float64) {
		minX, maxX := x1, x2
		if x2 < x1 {
			minX, maxX = x2, x1
		}
		minY, maxY := y1, y2
		if y2 < y1 {
			minY, maxY = y2, y1
		}
		cx0, cy0 := cellOf(minX, minY)
		cx1, cy1 := cellOf(maxX, maxY)
		for cy := cy0; cy <= cy1; cy++ {
			rowOff := cy * gridW
			for cx := cx0; cx <= cx1; cx++ {
				ci := rowOff + cx
				edgeBuckets[ci] = append(edgeBuckets[ci], edgeIdx)
			}
		}
		edgeStamp = append(edgeStamp, 0)
	}

	// 3. Build network: 3D Union-Find MST + loops OR 2D planar graph.
	var acceptedEdges []candidateEdge
	if has3D {
		parent := make([]int, n)
		rank := make([]int, n)
		degree := make([]int, n)
		for i := range parent {
			parent[i] = i
		}
		find := func(x int) int {
			root := x
			for parent[root] != root {
				root = parent[root]
			}
			curr := x
			for curr != root {
				next := parent[curr]
				parent[curr] = root
				curr = next
			}
			return root
		}
		union := func(a, b int) bool {
			ra, rb := find(a), find(b)
			if ra == rb {
				return false
			}
			if rank[ra] < rank[rb] {
				parent[ra] = rb
			} else if rank[ra] > rank[rb] {
				parent[rb] = ra
			} else {
				parent[rb] = ra
				rank[ra]++
			}
			return true
		}

		acceptedKeys := make(map[uint64]struct{}, n*2)

		// Pass A: 3D MST
		for _, cand := range candidateList {
			if union(cand.idxA, cand.idxB) {
				eIdx := len(acceptedEdges)
				acceptedEdges = append(acceptedEdges, cand)
				insertEdgeGrid(eIdx, xs[cand.idxA], ys[cand.idxA], xs[cand.idxB], ys[cand.idxB])
				degree[cand.idxA]++
				degree[cand.idxB]++
				acceptedKeys[packEdge(cand.idxA, cand.idxB)] = struct{}{}
			}
		}

		// Pass B: Tactical loops (degree <= 4, clearance, Gabriel sphere, near-coplanar crossing)
		for _, cand := range candidateList {
			k := packEdge(cand.idxA, cand.idxB)
			if _, exists := acceptedKeys[k]; exists {
				continue
			}
			if degree[cand.idxA] >= 4 || degree[cand.idxB] >= 4 {
				continue
			}
			ax, ay, az := xs[cand.idxA], ys[cand.idxA], zs[cand.idxA]
			bx, by, bz := xs[cand.idxB], ys[cand.idxB], zs[cand.idxB]
			idA, idB := systems[cand.idxA].ID, systems[cand.idxB].ID
			midX := (ax + bx) * 0.5
			midY := (ay + by) * 0.5
			midZ := (az + bz) * 0.5
			gabrielR := cand.dist * 0.5 * 0.8
			gabrielRSq := gabrielR * gabrielR
			pad := math.Max(15, gabrielR)
			minX, maxX := math.Min(ax, bx)-pad, math.Max(ax, bx)+pad
			minY, maxY := math.Min(ay, by)-pad, math.Max(ay, by)+pad
			minZ, maxZ := math.Min(az, bz)-pad, math.Max(az, bz)+pad

			blocked := false
			scx0, scy0 := cellOf(minX, minY)
			scx1, scy1 := cellOf(maxX, maxY)
		starLoop3D:
			for cy := scy0; cy <= scy1; cy++ {
				rowOff := cy * gridW
				for cx := scx0; cx <= scx1; cx++ {
					for s := sysHeads[rowOff+cx]; s >= 0; s = sysNext[s] {
						if s == cand.idxA || s == cand.idxB {
							continue
						}
						cxp, cyp, czp := xs[s], ys[s], zs[s]
						if cxp < minX || cxp > maxX || cyp < minY || cyp > maxY || czp < minZ || czp > maxZ {
							continue
						}
						if DistToSegmentSq3D(cxp, cyp, czp, ax, ay, az, bx, by, bz) < 14*14 {
							blocked = true
							break starLoop3D
						}
						gdx, gdy, gdz := cxp-midX, cyp-midY, czp-midZ
						if gdx*gdx+gdy*gdy+gdz*gdz < gabrielRSq {
							blocked = true
							break starLoop3D
						}
					}
				}
			}
			if blocked {
				continue
			}

			curStamp++
			crossesNearCoplanar := false
			ecx0, ecy0 := cellOf(math.Min(ax, bx), math.Min(ay, by))
			ecx1, ecy1 := cellOf(math.Max(ax, bx), math.Max(ay, by))
		edgeLoop3D:
			for cy := ecy0; cy <= ecy1; cy++ {
				rowOff := cy * gridW
				for cx := ecx0; cx <= ecx1; cx++ {
					for _, eIdx := range edgeBuckets[rowOff+cx] {
						if edgeStamp[eIdx] == curStamp {
							continue
						}
						edgeStamp[eIdx] = curStamp
						existing := acceptedEdges[eIdx]
						esID, etID := systems[existing.idxA].ID, systems[existing.idxB].ID
						if esID == idA || esID == idB || etID == idA || etID == idB {
							continue
						}
						eMidZ := (zs[existing.idxA] + zs[existing.idxB]) * 0.5
						if math.Abs(midZ-eMidZ) >= 20 {
							continue
						}
						if DoSegmentsCross(ax, ay, bx, by, xs[existing.idxA], ys[existing.idxA], xs[existing.idxB], ys[existing.idxB]) {
							crossesNearCoplanar = true
							break edgeLoop3D
						}
					}
				}
			}
			if crossesNearCoplanar {
				continue
			}

			eIdx := len(acceptedEdges)
			acceptedEdges = append(acceptedEdges, cand)
			insertEdgeGrid(eIdx, ax, ay, bx, by)
			degree[cand.idxA]++
			degree[cand.idxB]++
			acceptedKeys[k] = struct{}{}
		}
	} else {
		for _, cand := range candidateList {
			ax, ay := xs[cand.idxA], ys[cand.idxA]
			bx, by := xs[cand.idxB], ys[cand.idxB]
			idA, idB := systems[cand.idxA].ID, systems[cand.idxB].ID
			minX, maxX := math.Min(ax, bx)-15, math.Max(ax, bx)+15
			minY, maxY := math.Min(ay, by)-15, math.Max(ay, by)+15

			passesThroughStar := false
			scx0, scy0 := cellOf(minX, minY)
			scx1, scy1 := cellOf(maxX, maxY)
		starLoop2D:
			for cy := scy0; cy <= scy1; cy++ {
				rowOff := cy * gridW
				for cx := scx0; cx <= scx1; cx++ {
					for s := sysHeads[rowOff+cx]; s >= 0; s = sysNext[s] {
						cxp, cyp := xs[s], ys[s]
						if cxp < minX || cxp > maxX || cyp < minY || cyp > maxY {
							continue
						}
						if systems[s].ID == idA || systems[s].ID == idB {
							continue
						}
						if DistToSegmentSq(cxp, cyp, ax, ay, bx, by) < 14*14 {
							passesThroughStar = true
							break starLoop2D
						}
					}
				}
			}
			if passesThroughStar {
				continue
			}

			curStamp++
			crossesOther := false
			ecx0, ecy0 := cellOf(math.Min(ax, bx), math.Min(ay, by))
			ecx1, ecy1 := cellOf(math.Max(ax, bx), math.Max(ay, by))
		edgeLoop2D:
			for cy := ecy0; cy <= ecy1; cy++ {
				rowOff := cy * gridW
				for cx := ecx0; cx <= ecx1; cx++ {
					for _, eIdx := range edgeBuckets[rowOff+cx] {
						if edgeStamp[eIdx] == curStamp {
							continue
						}
						edgeStamp[eIdx] = curStamp
						existing := acceptedEdges[eIdx]
						esID, etID := systems[existing.idxA].ID, systems[existing.idxB].ID
						if esID == idA || esID == idB || etID == idA || etID == idB {
							continue
						}
						if DoSegmentsCross(ax, ay, bx, by, xs[existing.idxA], ys[existing.idxA], xs[existing.idxB], ys[existing.idxB]) {
							crossesOther = true
							break edgeLoop2D
						}
					}
				}
			}
			if !crossesOther {
				eIdx := len(acceptedEdges)
				acceptedEdges = append(acceptedEdges, cand)
				insertEdgeGrid(eIdx, ax, ay, bx, by)
			}
		}
	}

	// 4. Map accepted edges to SectorHyperlane.
	mapped := make([]SectorHyperlane, 0, len(acceptedEdges))
	for _, e := range acceptedEdges {
		src := &systems[e.idxA]
		dst := &systems[e.idxB]
		mapped = append(mapped, SectorHyperlane{
			ID:          fmt.Sprintf("HL-%s__%s", src.ID, dst.ID),
			SourceID:    src.ID,
			TargetID:    dst.ID,
			SourceCoord: src.Coord,
			TargetCoord: dst.Coord,
			X1:          src.X,
			Y1:          src.Y,
			X2:          dst.X,
			Y2:          dst.Y,
			LengthPx:    JSRound(e.dist),
			LengthLy:    RoundFixed(e.dist*0.15, 1),
		})
	}

	// 5. Connect border systems to nearest hexagon edge.
	if len(hexVertices) == 6 {
		const edgeThresholdPx = 135.0
		var edgeLanes []SectorHyperlane
		// Track all mapped + accepted edge lanes in the spatial grid so border checks stay O(1) amortized.
		baseEdgeCount := len(mapped)
		edgeLaneBuckets := make([][]int, gridCells)
		edgeLaneStamp := make([]uint32, 0, 128)

		for si := 0; si < n; si++ {
			star := &systems[si]
			closestEdgeIdx := -1
			minEdgeDist := math.Inf(1)
			bestProjX, bestProjY := 0.0, 0.0

			for k := 0; k < 6; k++ {
				v1 := hexVertices[k]
				v2 := hexVertices[(k+1)%6]
				px, py, dist := ProjectPointToSegment(star.X, star.Y, v1.X, v1.Y, v2.X, v2.Y)
				if dist < minEdgeDist {
					minEdgeDist = dist
					closestEdgeIdx = k
					bestProjX = px
					bestProjY = py
				}
			}

			if closestEdgeIdx >= 0 && minEdgeDist <= edgeThresholdPx {
				blocked := false
				eMinX, eMaxX := math.Min(star.X, bestProjX)-15, math.Max(star.X, bestProjX)+15
				eMinY, eMaxY := math.Min(star.Y, bestProjY)-15, math.Max(star.Y, bestProjY)+15

				scx0, scy0 := cellOf(eMinX, eMinY)
				scx1, scy1 := cellOf(eMaxX, eMaxY)
			borderStarLoop:
				for cy := scy0; cy <= scy1; cy++ {
					rowOff := cy * gridW
					for cx := scx0; cx <= scx1; cx++ {
						for s := sysHeads[rowOff+cx]; s >= 0; s = sysNext[s] {
							ox, oy := xs[s], ys[s]
							if ox < eMinX || ox > eMaxX || oy < eMinY || oy > eMaxY {
								continue
							}
							if systems[s].ID == star.ID {
								continue
							}
							if DistToSegmentSq(ox, oy, star.X, star.Y, bestProjX, bestProjY) < 14*14 {
								blocked = true
								break borderStarLoop
							}
						}
					}
				}
				if blocked {
					continue
				}

				curStamp++
				ecx0, ecy0 := cellOf(math.Min(star.X, bestProjX), math.Min(star.Y, bestProjY))
				ecx1, ecy1 := cellOf(math.Max(star.X, bestProjX), math.Max(star.Y, bestProjY))
			borderMappedLoop:
				for cy := ecy0; cy <= ecy1; cy++ {
					rowOff := cy * gridW
					for cx := ecx0; cx <= ecx1; cx++ {
						for _, eIdx := range edgeBuckets[rowOff+cx] {
							if eIdx >= baseEdgeCount || edgeStamp[eIdx] == curStamp {
								continue
							}
							edgeStamp[eIdx] = curStamp
							existing := &mapped[eIdx]
							if existing.SourceID == star.ID || existing.TargetID == star.ID {
								continue
							}
							if DoSegmentsCross(star.X, star.Y, bestProjX, bestProjY, existing.X1, existing.Y1, existing.X2, existing.Y2) {
								blocked = true
								break borderMappedLoop
							}
						}
					}
				}
				if blocked {
					continue
				}

				curStamp++
			borderEdgeLoop:
				for cy := ecy0; cy <= ecy1; cy++ {
					rowOff := cy * gridW
					for cx := ecx0; cx <= ecx1; cx++ {
						for _, elIdx := range edgeLaneBuckets[rowOff+cx] {
							if edgeLaneStamp[elIdx] == curStamp {
								continue
							}
							edgeLaneStamp[elIdx] = curStamp
							existingEdge := &edgeLanes[elIdx]
							if DoSegmentsCross(star.X, star.Y, bestProjX, bestProjY, existingEdge.X1, existingEdge.Y1, existingEdge.X2, existingEdge.Y2) {
								blocked = true
								break borderEdgeLoop
							}
						}
					}
				}
				if blocked {
					continue
				}

				elIdx := len(edgeLanes)
				edgeLanes = append(edgeLanes, SectorHyperlane{
					ID:          fmt.Sprintf("HL-EDGE-%s", star.ID),
					SourceID:    star.ID,
					TargetID:    fmt.Sprintf("EDGE-%d", closestEdgeIdx),
					SourceCoord: star.Coord,
					TargetCoord: "EDGE",
					X1:          star.X,
					Y1:          star.Y,
					X2:          bestProjX,
					Y2:          bestProjY,
					LengthPx:    JSRound(minEdgeDist),
					LengthLy:    RoundFixed(minEdgeDist*0.15, 1),
					IsEdgeLane:  true,
				})
				edgeLaneStamp = append(edgeLaneStamp, 0)
				for cy := ecy0; cy <= ecy1; cy++ {
					rowOff := cy * gridW
					for cx := ecx0; cx <= ecx1; cx++ {
						ci := rowOff + cx
						edgeLaneBuckets[ci] = append(edgeLaneBuckets[ci], elIdx)
					}
				}
			}
		}
		mapped = append(mapped, edgeLanes...)
	}

	return mapped
}
