package architect

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

type ExportSystemRequest struct {
	Format          string                     `json:"format"` // spaceengine | stellaris | stargen | architect_stellaris
	System          *RealisticStarSystemResult `json:"system,omitempty"`
	ArchitectSystem *ArchitectSystem           `json:"architectSystem,omitempty"`
}

// ExportArtifactResponse is the response returned by export endpoints.
type ExportArtifactResponse struct {
	Format   string `json:"format"`
	Filename string `json:"filename"`
	MimeType string `json:"mimeType"`
	Content  string `json:"content"`
}

// ExportSystem exports either a RealisticStarSystemResult or an ArchitectSystem in the requested format.
func (s *Service) ExportSystem(req ExportSystemRequest) (ExportArtifactResponse, error) {
	format := strings.ToLower(strings.TrimSpace(req.Format))
	if format == "" {
		format = "stellaris"
	}
	if req.ArchitectSystem != nil && (format == "architect_stellaris" || req.System == nil) {
		script := GenerateArchitectStellarisScript(*req.ArchitectSystem)
		slug := nonAlnumRe.ReplaceAllString(strings.ToLower(req.ArchitectSystem.ID), "_")
		if slug == "" {
			slug = "architect_system"
		}
		return ExportArtifactResponse{
			Format:   "stellaris",
			Filename: slug + ".txt",
			MimeType: "text/plain; charset=utf-8",
			Content:  script,
		}, nil
	}
	if req.System == nil {
		return ExportArtifactResponse{}, fmt.Errorf("%w: system payload is required", ErrInvalidInput)
	}
	name := req.System.Step1.Name
	if name == "" {
		name = req.System.Step1.ID
	}
	if name == "" {
		name = fmt.Sprintf("system_%d", req.System.Roll)
	}
	slug := nonAlnumRe.ReplaceAllString(strings.ToLower(name), "_")

	switch format {
	case "spaceengine", "spaceengine_sc", "sc":
		return ExportArtifactResponse{
			Format:   "spaceengine",
			Filename: slug + ".sc",
			MimeType: "text/plain; charset=utf-8",
			Content:  ExportSystemAsSpaceEngineSc(*req.System),
		}, nil
	case "stellaris", "stellaris_initializer", "txt":
		return ExportArtifactResponse{
			Format:   "stellaris",
			Filename: slug + "_initializer.txt",
			MimeType: "text/plain; charset=utf-8",
			Content:  ExportSystemAsStellarisInitializer(*req.System),
		}, nil
	case "stargen", "json":
		raw, err := json.MarshalIndent(req.System, "", "  ")
		if err != nil {
			return ExportArtifactResponse{}, err
		}
		return ExportArtifactResponse{
			Format:   "stargen",
			Filename: slug + ".json",
			MimeType: "application/json",
			Content:  string(raw),
		}, nil
	default:
		return ExportArtifactResponse{}, fmt.Errorf("%w: unsupported export format %q", ErrInvalidInput, req.Format)
	}
}

// ExportSectorRequest configures POST /api/architect/export/sector.
type ExportSectorRequest struct {
	Format                    string            `json:"format"` // stellaris-static-galaxy | spaceengine-sector | stargen-sector
	GridData                  SectorHexGridData `json:"gridData"`
	Empires                   []SectorEmpire    `json:"empires,omitempty"`
	ActiveEmpireID            *string           `json:"activeEmpireId,omitempty"`
	IncludeSystemInitializers bool              `json:"includeSystemInitializers,omitempty"`
}

// ExportSector exports a sector in Stellaris static_galaxy_scenario, SpaceEngine .sc, or Zook JSON format.
func (s *Service) ExportSector(req ExportSectorRequest) (ExportArtifactResponse, error) {
	format := strings.ToLower(strings.TrimSpace(req.Format))
	if format == "" {
		format = "stellaris-static-galaxy"
	}
	name := req.GridData.Config.Name
	if name == "" {
		name = fmt.Sprintf("sector_%d", req.GridData.Config.Seed)
	}
	slug := nonAlnumRe.ReplaceAllString(strings.ToLower(name), "_")

	switch format {
	case "stellaris-static-galaxy", "stellaris":
		return ExportArtifactResponse{
			Format:   "stellaris-static-galaxy",
			Filename: slug + "_static_galaxy.txt",
			MimeType: "text/plain; charset=utf-8",
			Content:  ExportSectorAsStellarisStaticGalaxy(req.GridData, req.Empires, req.IncludeSystemInitializers),
		}, nil
	case "spaceengine-sector", "spaceengine":
		return ExportArtifactResponse{
			Format:   "spaceengine-sector",
			Filename: slug + "_sector.sc",
			MimeType: "text/plain; charset=utf-8",
			Content:  ExportSectorAsSpaceEngineSc(req.GridData),
		}, nil
	case "stargen-sector", "json":
		txt, err := ExportSectorAsZookJSON(req.GridData, req.Empires, req.ActiveEmpireID)
		if err != nil {
			return ExportArtifactResponse{}, err
		}
		return ExportArtifactResponse{
			Format:   "stargen-sector",
			Filename: slug + "_sector.json",
			MimeType: "application/json",
			Content:  txt,
		}, nil
	default:
		return ExportArtifactResponse{}, fmt.Errorf("%w: unsupported sector export format %q", ErrInvalidInput, req.Format)
	}
}

// ImportStellarisRequest configures POST /api/architect/import/stellaris.
type ImportStellarisRequest struct {
	Script string                           `json:"script"`
	Mode   string                           `json:"mode,omitempty"` // system | sector | auto
	Config *StellarisImportConversionConfig `json:"config,omitempty"`
}

// ImportStellarisResponse returns parsed initializer blocks and reconstructed physical systems (or sector).
type ImportStellarisResponse struct {
	Mode         string                       `json:"mode"`
	Initializers []ParsedStellarisInitializer `json:"initializers,omitempty"`
	Systems      []RealisticStarSystemResult  `json:"systems,omitempty"`
	SectorImport *ParsedSectorImportResult    `json:"sectorImport,omitempty"`
}

// ImportStellaris parses Stellaris initializer scripts or static_galaxy_scenario text into physical models.
func (s *Service) ImportStellaris(req ImportStellarisRequest) (ImportStellarisResponse, error) {
	script := strings.TrimSpace(req.Script)
	if script == "" {
		return ImportStellarisResponse{}, fmt.Errorf("%w: script cannot be empty", ErrInvalidInput)
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "" || mode == "auto" {
		if strings.Contains(script, "static_galaxy_scenario") || strings.HasPrefix(script, "{") {
			mode = "sector"
		} else {
			mode = "system"
		}
	}
	if mode == "sector" {
		parsed, err := ParseImportedSectorData(script)
		if err != nil {
			return ImportStellarisResponse{}, fmt.Errorf("%w: %v", ErrInvalidInput, err)
		}
		return ImportStellarisResponse{Mode: "sector", SectorImport: &parsed}, nil
	}

	cfg := DefaultStellarisImportConfig()
	if req.Config != nil {
		cfg = *req.Config
	}
	inits := ParseStellarisInitializerScript(script)
	if len(inits) == 0 {
		return ImportStellarisResponse{}, fmt.Errorf("%w: no Stellaris system initializers found", ErrInvalidInput)
	}
	systems := make([]RealisticStarSystemResult, 0, len(inits))
	for _, init := range inits {
		systems = append(systems, ConvertStellarisInitializerToRealisticSystem(init, cfg))
	}
	return ImportStellarisResponse{Mode: "system", Initializers: inits, Systems: systems}, nil
}

// CompileProjectResponse bundles compiled Stellaris scenario + system initializers for a cloud project.
type CompileProjectResponse struct {
	ProjectID            string            `json:"projectId"`
	ProjectName          string            `json:"projectName"`
	SystemCount          int               `json:"systemCount"`
	HyperlaneCount       int               `json:"hyperlaneCount"`
	StaticGalaxyScenario string            `json:"staticGalaxyScenario"`
	SystemInitializers   map[string]string `json:"systemInitializers"`
	CombinedScript       string            `json:"combinedScript"`
}

// CompileProject compiles a persisted cloud Architect project into Stellaris scenario + initializer scripts.
func (s *Service) CompileProject(ctx context.Context, principal contracts.Principal, projectID string) (CompileProjectResponse, error) {
	proj, err := s.GetProject(ctx, principal, projectID)
	if err != nil {
		return CompileProjectResponse{}, err
	}
	inits := make(map[string]string, len(proj.Systems))
	keys := make([]string, 0, len(proj.Systems))
	for k := range proj.Systems {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	var combined strings.Builder
	combined.WriteString("# ============================================================================\n")
	fmt.Fprintf(&combined, "# Zook Astro Architect Project Bundle: %s\n", proj.Name)
	combined.WriteString("# ============================================================================\n\n")

	var gal strings.Builder
	gal.WriteString("static_galaxy_scenario = {\n")
	fmt.Fprintf(&gal, "\tname = \"%s\"\n\tpriority = 0\n\tdefault = no\n\trandom_hyperlanes = no\n\n", proj.Name)
	nodeIndex := make(map[string]int, len(proj.GalaxyNodes))
	for i, n := range proj.GalaxyNodes {
		nodeIndex[n.ID] = i
		fmt.Fprintf(&gal, "\tsystem = {\n\t\tid = \"%d\"\n\t\tname = \"%s\"\n\t\tposition = { x = %s y = %s }\n",
			i, n.Name, fmtJSFloat(n.X), fmtJSFloat(n.Y))
		if sys, ok := proj.Systems[n.ID]; ok && sys.ID != "" {
			fmt.Fprintf(&gal, "\t\tinitializer = %s\n", sys.ID)
		}
		gal.WriteString("\t}\n")
	}
	for _, lane := range proj.Hyperlanes {
		fi, ok1 := nodeIndex[lane[0]]
		ti, ok2 := nodeIndex[lane[1]]
		if ok1 && ok2 {
			fmt.Fprintf(&gal, "\tadd_hyperlane = { from = \"%d\" to = \"%d\" }\n", fi, ti)
		}
	}
	gal.WriteString("}\n")

	combined.WriteString(gal.String())
	for _, k := range keys {
		script := GenerateArchitectStellarisScript(proj.Systems[k])
		inits[k] = script
		combined.WriteString("\n")
		combined.WriteString(script)
		combined.WriteString("\n")
	}

	s.publish(ctx, contracts.Event{
		Type:    EventProjectCompiled,
		OrgID:   proj.OrgID,
		ActorID: principal.UserID,
		Payload: map[string]any{"projectId": proj.ID, "systemCount": len(inits)},
	})

	return CompileProjectResponse{
		ProjectID:            proj.ID,
		ProjectName:          proj.Name,
		SystemCount:          len(inits),
		HyperlaneCount:       len(proj.Hyperlanes),
		StaticGalaxyScenario: gal.String(),
		SystemInitializers:   inits,
		CombinedScript:       combined.String(),
	}, nil
}
