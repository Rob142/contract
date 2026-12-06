"""Add Stage 1 Core Transaction Engine tables and columns (A2/B2/R1-R11)."""

from alembic import op

revision = "0034"
down_revision = "0033"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE scope_versions (
            id uuid PRIMARY KEY,
            project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            seq integer NOT NULL,
            source_kind text NOT NULL,
            source_id uuid,
            status text NOT NULL DEFAULT 'active',
            total_amount numeric(14, 0) NOT NULL DEFAULT 0,
            included_revisions integer,
            due_date date,
            client_due_date date,
            scope_summary text NOT NULL DEFAULT '',
            exclusions text NOT NULL DEFAULT '',
            payment_summary text NOT NULL DEFAULT '',
            rate_plan jsonb NOT NULL DEFAULT '{}'::jsonb,
            external_source_ref text,
            accepted_by uuid REFERENCES users(id),
            accepted_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (project_id, seq)
        );
        CREATE INDEX scope_versions_project_idx ON scope_versions(project_id, seq DESC);

        CREATE TABLE project_obligations (
            id uuid PRIMARY KEY,
            project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            scope_version_id uuid REFERENCES scope_versions(id) ON DELETE SET NULL,
            seq integer NOT NULL,
            kind text NOT NULL,
            title text NOT NULL,
            acceptance_criteria text NOT NULL DEFAULT '',
            due_date date,
            status text NOT NULL DEFAULT 'pending',
            material_note text NOT NULL DEFAULT '',
            submitted_by uuid REFERENCES users(id),
            submitted_at timestamptz,
            decided_by uuid REFERENCES users(id),
            decided_at timestamptz,
            approved_delivery_version_id uuid REFERENCES client_delivery_versions(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX project_obligations_project_idx ON project_obligations(project_id, seq);

        CREATE TABLE change_proposals (
            id uuid PRIMARY KEY,
            project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            seq integer NOT NULL,
            base_scope_version_id uuid REFERENCES scope_versions(id) ON DELETE SET NULL,
            title text NOT NULL,
            reason text NOT NULL DEFAULT '',
            before_scope text NOT NULL DEFAULT '',
            after_scope text NOT NULL DEFAULT '',
            amount_delta numeric(14, 0) NOT NULL DEFAULT 0,
            due_date_delta_days integer NOT NULL DEFAULT 0,
            counts_as_revision boolean NOT NULL DEFAULT false,
            work_started_before_agreement boolean NOT NULL DEFAULT false,
            source_kind text NOT NULL DEFAULT 'manual',
            source_id uuid,
            extra_quote_id uuid REFERENCES extra_quotes(id) ON DELETE SET NULL,
            status text NOT NULL DEFAULT 'proposed',
            proposed_by uuid NOT NULL REFERENCES users(id),
            decided_by uuid REFERENCES users(id),
            decided_at timestamptz,
            applied_scope_version_id uuid REFERENCES scope_versions(id) ON DELETE SET NULL,
            applied_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (project_id, seq)
        );
        CREATE INDEX change_proposals_project_idx ON change_proposals(project_id, seq DESC);

        CREATE TABLE billing_entitlements (
            id uuid PRIMARY KEY,
            project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            scope_version_id uuid REFERENCES scope_versions(id) ON DELETE SET NULL,
            obligation_id uuid REFERENCES project_obligations(id) ON DELETE SET NULL,
            payment_term_id uuid REFERENCES payment_terms(id) ON DELETE SET NULL,
            extra_quote_id uuid REFERENCES extra_quotes(id) ON DELETE SET NULL,
            change_proposal_id uuid REFERENCES change_proposals(id) ON DELETE SET NULL,
            professional_record_id uuid REFERENCES professional_records(id) ON DELETE SET NULL,
            seq integer NOT NULL,
            kind text NOT NULL,
            label text NOT NULL,
            amount numeric(14, 0) NOT NULL,
            due_date date,
            conflict_status text NOT NULL DEFAULT 'none',
            conflict_note text NOT NULL DEFAULT '',
            external_conflict_amount numeric(14, 0),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX billing_entitlements_project_idx ON billing_entitlements(project_id, seq);

        ALTER TABLE client_project_members
            ADD COLUMN can_review boolean NOT NULL DEFAULT false,
            ADD COLUMN can_terms boolean NOT NULL DEFAULT false;

        UPDATE client_project_members m
        SET can_review = true, can_terms = true
        FROM client_project_links l
        WHERE m.link_id = l.id AND l.approver_id = m.user_id;

        ALTER TABLE client_deliveries
            ADD COLUMN obligation_id uuid REFERENCES project_obligations(id) ON DELETE SET NULL;

        ALTER TABLE tasks
            ADD COLUMN obligation_id uuid REFERENCES project_obligations(id) ON DELETE SET NULL;

        ALTER TABLE invoice_items
            ADD COLUMN entitlement_id uuid REFERENCES billing_entitlements(id) ON DELETE SET NULL,
            ADD COLUMN external_exception_reason text;

        ALTER TABLE projects
            ADD COLUMN work_closed_at timestamptz,
            ADD COLUMN work_closed_by uuid REFERENCES users(id),
            ADD COLUMN settlement_closed_at timestamptz,
            ADD COLUMN closure_reason text,
            ADD COLUMN closure_note text;
    """)


def downgrade() -> None:
    raise RuntimeError("Core transaction engine audit history must be preserved")
