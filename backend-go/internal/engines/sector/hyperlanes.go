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
func GenerateProceduralHyperlanes(systems []SectorHexSystem, hexVertices []Point2D) []SectorHyperlane {
	if len(systems) < 2 {
		return []SectorHyperlane{}
	}

	has3D := false
	for _, s := range systems {
		if s.Z != nil && math.Abs(*s.Z) > 1e-3 {
			has3D = true
			break
		}
	}
	kNeighbors := 4
	if has3D {
		kNeighbors = 6
	}

	type candidateEdge struct {
		idxA   int
		idxB   int
		source SectorHexSystem
		target SectorHexSystem
		distSq float64
		dist   float64
		order  int
	}

	candidateMap := make(map[string]candidateEdge, len(systems)*kNeighbors)
	var candidateList []candidateEdge

	type neighbor struct {
		idx    int
		star   SectorHexSystem
		distSq float64
	}

	// 1. Connect each star to its K closest neighbors (preserving JS Map insertion order).
	for i := 0; i < len(systems); i++ {
		starA := systems[i]
		az := sysZ(starA)
		neighbors := make([]neighbor, 0, kNeighbors)
		for j := 0; j < len(systems); j++ {
			if i == j {
				continue
			}
			starB := systems[j]
			dx := starA.X - starB.X
			dy := starA.Y - starB.Y
			dz := az - sysZ(starB)
			dSq := dx*dx + dy*dy + dz*dz
			if len(neighbors) < kNeighbors {
				neighbors = append(neighbors, neighbor{idx: j, star: starB, distSq: dSq})
				sort.SliceStable(neighbors, func(a, b int) bool { return neighbors[a].distSq < neighbors[b].distSq })
			} else if dSq < neighbors[kNeighbors-1].distSq {
				neighbors[kNeighbors-1] = neighbor{idx: j, star: starB, distSq: dSq}
				sort.SliceStable(neighbors, func(a, b int) bool { return neighbors[a].distSq < neighbors[b].distSq })
			}
		}

		for _, nb := range neighbors {
			var idKey string
			if starA.ID < nb.star.ID {
				idKey = starA.ID + "__" + nb.star.ID
			} else {
				idKey = nb.star.ID + "__" + starA.ID
			}
			if _, exists := candidateMap[idKey]; !exists {
				edge := candidateEdge{
					idxA:   i,
					idxB:   nb.idx,
					source: starA,
					target: nb.star,
					distSq: nb.distSq,
					dist:   math.Sqrt(nb.distSq),
					order:  len(candidateList),
				}
				candidateMap[idKey] = edge
				candidateList = append(candidateList, edge)
			}
		}
	}

	// 2. Sort candidate edges ascending by distance (stable matching ES2019 Array.sort).
	sort.SliceStable(candidateList, func(a, b int) bool {
		return candidateList[a].dist < candidateList[b].dist
	})

	// 3. Build network: 3D Union-Find MST + loops OR 2D planar graph.
	var acceptedEdges []candidateEdge
	if has3D {
		parent := make([]int, len(systems))
		rank := make([]int, len(systems))
		degree := make([]int, len(systems))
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

		edgeKey := func(a, b int) string {
			if a < b {
				return fmt.Sprintf("%d_%d", a, b)
			}
			return fmt.Sprintf("%d_%d", b, a)
		}
		acceptedKeys := make(map[string]bool)

		// Pass A: 3D MST
		for _, cand := range candidateList {
			if union(cand.idxA, cand.idxB) {
				acceptedEdges = append(acceptedEdges, cand)
				degree[cand.idxA]++
				degree[cand.idxB]++
				acceptedKeys[edgeKey(cand.idxA, cand.idxB)] = true
			}
		}

		// Pass B: Tactical loops (degree <= 4, clearance, Gabriel sphere, near-coplanar crossing)
		for _, cand := range candidateList {
			k := edgeKey(cand.idxA, cand.idxB)
			if acceptedKeys[k] {
				continue
			}
			if degree[cand.idxA] >= 4 || degree[cand.idxB] >= 4 {
				continue
			}
			a, b := cand.source, cand.target
			az, bz := sysZ(a), sysZ(b)
			midX := (a.X + b.X) * 0.5
			midY := (a.Y + b.Y) * 0.5
			midZ := (az + bz) * 0.5
			gabrielR := cand.dist * 0.5 * 0.8
			gabrielRSq := gabrielR * gabrielR
			pad := math.Max(15, gabrielR)
			minX, maxX := math.Min(a.X, b.X)-pad, math.Max(a.X, b.X)+pad
			minY, maxY := math.Min(a.Y, b.Y)-pad, math.Max(a.Y, b.Y)+pad
			minZ, maxZ := math.Min(az, bz)-pad, math.Max(az, bz)+pad

			blocked := false
			for s := 0; s < len(systems); s++ {
				if s == cand.idxA || s == cand.idxB {
					continue
				}
				c := systems[s]
				cz := sysZ(c)
				if c.X < minX || c.X > maxX || c.Y < minY || c.Y > maxY || cz < minZ || cz > maxZ {
					continue
				}
				if DistToSegmentSq3D(c.X, c.Y, cz, a.X, a.Y, az, b.X, b.Y, bz) < 14*14 {
					blocked = true
					break
				}
				gdx, gdy, gdz := c.X-midX, c.Y-midY, cz-midZ
				if gdx*gdx+gdy*gdy+gdz*gdz < gabrielRSq {
					blocked = true
					break
				}
			}
			if blocked {
				continue
			}

			crossesNearCoplanar := false
			for _, existing := range acceptedEdges {
				if existing.source.ID == a.ID || existing.source.ID == b.ID ||
					existing.target.ID == a.ID || existing.target.ID == b.ID {
					continue
				}
				eMidZ := (sysZ(existing.source) + sysZ(existing.target)) * 0.5
				if math.Abs(midZ-eMidZ) >= 20 {
					continue
				}
				if DoSegmentsCross(a.X, a.Y, b.X, b.Y, existing.source.X, existing.source.Y, existing.target.X, existing.target.Y) {
					crossesNearCoplanar = true
					break
				}
			}
			if crossesNearCoplanar {
				continue
			}

			acceptedEdges = append(acceptedEdges, cand)
			degree[cand.idxA]++
			degree[cand.idxB]++
			acceptedKeys[k] = true
		}
	} else {
		for _, cand := range candidateList {
			a, b := cand.source, cand.target
			minX, maxX := math.Min(a.X, b.X)-15, math.Max(a.X, b.X)+15
			minY, maxY := math.Min(a.Y, b.Y)-15, math.Max(a.Y, b.Y)+15

			passesThroughStar := false
			for s := 0; s < len(systems); s++ {
				c := systems[s]
				if c.X < minX || c.X > maxX || c.Y < minY || c.Y > maxY {
					continue
				}
				if c.ID == a.ID || c.ID == b.ID {
					continue
				}
				if DistToSegmentSq(c.X, c.Y, a.X, a.Y, b.X, b.Y) < 14*14 {
					passesThroughStar = true
					break
				}
			}
			if passesThroughStar {
				continue
			}

			crossesOther := false
			for _, existing := range acceptedEdges {
				if existing.source.ID == a.ID || existing.source.ID == b.ID ||
					existing.target.ID == a.ID || existing.target.ID == b.ID {
					continue
				}
				if DoSegmentsCross(a.X, a.Y, b.X, b.Y, existing.source.X, existing.source.Y, existing.target.X, existing.target.Y) {
					crossesOther = true
					break
				}
			}
			if !crossesOther {
				acceptedEdges = append(acceptedEdges, cand)
			}
		}
	}

	// 4. Map accepted edges to SectorHyperlane.
	mapped := make([]SectorHyperlane, 0, len(acceptedEdges))
	for _, e := range acceptedEdges {
		mapped = append(mapped, SectorHyperlane{
			ID:          fmt.Sprintf("HL-%s__%s", e.source.ID, e.target.ID),
			SourceID:    e.source.ID,
			TargetID:    e.target.ID,
			SourceCoord: e.source.Coord,
			TargetCoord: e.target.Coord,
			X1:          e.source.X,
			Y1:          e.source.Y,
			X2:          e.target.X,
			Y2:          e.target.Y,
			LengthPx:    JSRound(e.dist),
			LengthLy:    RoundFixed(e.dist*0.15, 1),
		})
	}

	// 5. Connect border systems to nearest hexagon edge.
	if len(hexVertices) == 6 {
		const edgeThresholdPx = 135.0
		var edgeLanes []SectorHyperlane

		for _, star := range systems {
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

				for _, other := range systems {
					if other.X < eMinX || other.X > eMaxX || other.Y < eMinY || other.Y > eMaxY {
						continue
					}
					if other.ID == star.ID {
						continue
					}
					if DistToSegmentSq(other.X, other.Y, star.X, star.Y, bestProjX, bestProjY) < 14*14 {
						blocked = true
						break
					}
				}
				if blocked {
					continue
				}

				for _, existing := range mapped {
					if existing.SourceID == star.ID || existing.TargetID == star.ID {
						continue
					}
					if DoSegmentsCross(star.X, star.Y, bestProjX, bestProjY, existing.X1, existing.Y1, existing.X2, existing.Y2) {
						blocked = true
						break
					}
				}
				if blocked {
					continue
				}

				for _, existingEdge := range edgeLanes {
					if DoSegmentsCross(star.X, star.Y, bestProjX, bestProjY, existingEdge.X1, existingEdge.Y1, existingEdge.X2, existingEdge.Y2) {
						blocked = true
						break
					}
				}
				if blocked {
					continue
				}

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
			}
		}
		mapped = append(mapped, edgeLanes...)
	}

	return mapped
}
