# My Small Family

**Phase 0 · proposed design for approval**  
A private Indonesian household ledger. Log a purchase in seconds, understand shared spending and review imported or agent-suggested records before they count.

This is a planning repository. There is no runnable application, live database, CI workflow or production deployment yet. All example records are fictional. Implementation and first production release require separate decisions.

## Review the proposal

1. [Product scope](docs/PRD.md) and [static desktop and mobile wireframes](docs/WIREFRAMES.html) · open the HTML locally.
2. [Architecture, compatibility and resource estimates](docs/ARCHITECTURE.md) and [security decisions](docs/SECURITY.md).
3. [Data model](docs/DATABASE.md), [financial rules and examples](docs/FINANCIAL_RULES.md) and [API boundaries](docs/API.md).
4. [Design system](docs/DESIGN_SYSTEM.md), [phase gates](docs/IMPLEMENTATION_PLAN.md) and [current evidence](docs/PROGRESS.md).
5. [Release setup](docs/DEPLOYMENT.md), [GitHub Actions](docs/CI_CD.md), [migrations](docs/DATABASE_MIGRATIONS.md) and [recovery](docs/BACKUP_RECOVERY.md).

**Recommended decision** — approve Phase 1 starting with an isolated passkey and D1 feasibility test. Assume no existing domain and no paid infrastructure. If an existing same-site domain is available, choose it before enrolling anyone. Use synthetic data until the release gates pass. No deployment follows from plan approval.
# family-financial
