package architect

import (
	"context"
	"errors"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

var (
	// ErrNotFound indicates the requested architect project does not exist or is invisible to the caller.
	ErrNotFound = errors.New("architect: project not found")
	// ErrForbidden indicates the caller lacks permission to access or mutate a project.
	ErrForbidden = errors.New("architect: forbidden")
	// ErrInvalidInput indicates malformed request data.
	ErrInvalidInput = errors.New("architect: invalid input")
	// ErrUnauthorized indicates an unauthenticated request to a protected endpoint.
	ErrUnauthorized = errors.New("architect: authentication required")
)

// Store defines tenant-isolated persistence for cloud Architect projects.
type Store interface {
	ListProjects(ctx context.Context, principal contracts.Principal, includePublic bool) ([]Project, error)
	GetProject(ctx context.Context, principal contracts.Principal, id string) (Project, error)
	CreateProject(ctx context.Context, principal contracts.Principal, proj Project) (Project, error)
	UpdateProject(ctx context.Context, principal contracts.Principal, proj Project) (Project, error)
	DeleteProject(ctx context.Context, principal contracts.Principal, id string) error
}
