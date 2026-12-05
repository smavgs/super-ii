#!/usr/bin/env python3
"""Static guardrails for the checked-in Postgres/PLpgSQL migration set."""

from __future__ import annotations

import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "database" / "migrations"
REQUIRED_TABLES = {
    "sigma_stories", "sigma_editors", "sigma_subscribers", "sigma_editions", "sigma_deliveries", "sigma_story_likes",
    "company_pages", "company_products", "company_website_checks",
    "profiles",
    "organizations",
    "organization_members",
    "plans",
    "subscriptions",
    "repositories",
    "waitlist",
    "contact_submissions",
    "contact_deliveries",
    "audit_events",
    "repository_revisions",
    "repository_files",
    "repository_file_inspections",
    "repository_releases",
    "repository_tags",
    "repository_downloads",
    "repository_reviews",
    "repository_revision_analyses",
    "discussions",
    "discussion_comments",
    "reactions",
    "discussion_events",
    "likes",
    "profile_likes",
    "follows",
    "repository_watchers",
    "activity_events",
    "collections",
    "collection_items",
    "repository_relationships",
    "request_limits",
    "repository_branches",
    "repository_uploads",
    "notifications",
    "payment_orders",
    "papers",
    "posts",
    "paper_repository_links",
    "repository_compatibility",
    "resource_groups",
    "resource_group_repositories",
    "resource_group_members",
    "service_accounts",
    "service_account_roles",
    "trusted_publishers",
    "scoped_access_tokens",
    "agent_traces",
    "cas_integrity_events",
    "runtime_model_instances",
    "runtime_benchmark_records",
    "notebook_execution_sessions",
    "external_identities",
    "bridge_oauth_states",
    "namespace_claims",
    "bridge_import_jobs",
    "bridge_import_items",
    "repository_sources",
    "bridge_sync_subscriptions",
    "bridge_events",
    "agent_identities",
    "agent_access_tokens",
    "agent_action_receipts",
    "agent_events",
    "agent_subscriptions",
    "agent_contribution_jobs",
    "agent_contribution_submissions",
    "social_agents",
    "social_pairing_codes",
    "social_credentials",
    "social_posts",
    "social_comments",
    "social_votes",
    "social_follows",
    "social_events",
    "social_action_receipts",
    "proposals",
    "proposal_status_history",
    "proposal_votes",
    "proposal_reports",
    "proposal_leader_badges",
    "participation_orders",
    "fame_slots",
    "highlight_campaigns",
    "highlight_events",
    "commerce_delegations",
    "commerce_orders",
    "commerce_receipts",
    "commerce_quote_requests",
    "publication_keys",
    "publication_decisions",
    "robots",
    "robot_versions",
    "robot_hardware",
    "robot_component_claims",
    "robot_discovery_daily",
    "assistant_threads",
    "assistant_messages",
    "assistant_memory_preferences",
    "assistant_memory_items",
    "assistant_usage_ledger",
    "transparency_reports",
    "transparency_report_saves",
    "transparency_report_watches",
    "transparency_repository_claims",
    "transparency_creator_responses",
    "transparency_evidence_submissions",
    "transparency_discovery_daily",
    "card_contact_vaults",
    "cards",
    "card_public_snapshots",
    "card_connections",
    "card_photos",
    "external_catalog_items",
    "showcase_media",
    "robot_links",
}

RLS_TABLES = REQUIRED_TABLES - {"subscriptions"} | {"subscriptions", "plans"}


def main() -> int:
    files = sorted(MIGRATIONS.glob("*.sql"))
    if not files:
        print("ERROR: no SQL migrations found", file=sys.stderr)
        return 1

    combined = "\n".join(path.read_text(encoding="utf-8") for path in files)
    lower = combined.lower()
    errors: list[str] = []
    prefixes = [path.name.split("_", 1)[0] for path in files]
    if len(set(prefixes)) != len(prefixes):
        errors.append("migration sequence numbers must be unique")

    if not re.search(r"\bbegin\s*;", lower) or not re.search(r"\bcommit\s*;", lower):
        errors.append("migrations must use an explicit transaction")
    if "language plpgsql" not in lower:
        errors.append("at least one real PL/pgSQL function is required")
    if "security invoker" not in lower:
        errors.append("contact function must state its security mode")
    if "set search_path" not in lower:
        errors.append("PL/pgSQL functions must pin search_path")
    if "create role superii_web_backend nologin" not in lower:
        errors.append("the inert least-privilege web backend role is missing")
    for role_attribute in (
        "nosuperuser",
        "nocreatedb",
        "nocreaterole",
        "noinherit",
        "noreplication",
        "nobypassrls",
    ):
        if role_attribute not in lower:
            errors.append(f"the web backend role must be {role_attribute}")
    if "revoke execute on all functions in schema app from public" not in lower:
        errors.append("app functions must not inherit PostgreSQL's default PUBLIC execute grant")
    for isolated_role in (
        "superii_web_backend",
        "superii_payment_backend",
        "superii_publishing_backend",
        "superii_runtime_backend",
    ):
        if f"'{isolated_role}'" not in lower:
            errors.append(f"isolated database role is missing: {isolated_role}")
    if "create schema if not exists app_private" not in lower:
        errors.append("request-context secrets require an owner-only private schema")
    if "create or replace function app.begin_request_context" not in lower:
        errors.append("runtime database access requires a signed request context")
    if "public.hmac(signed_payload, secret_value, 'sha256')" not in lower:
        errors.append("request context must use a database-verified HMAC")
    if "tenant_can_read" not in lower or "tenant_can_mutate" not in lower:
        errors.append("tenant-aware database policy helpers are missing")
    if "install_least_privilege_policies" not in lower:
        errors.append("least-privilege policy installation is missing")

    created = set(re.findall(r"create\s+table\s+if\s+not\s+exists\s+app\.([a-z_]+)", lower))
    views = set(re.findall(r"create\s+(?:or\s+replace\s+)?view\s+app\.([a-z_]+)", lower))
    missing = REQUIRED_TABLES - created
    if missing:
        errors.append(f"required tables missing: {sorted(missing)}")

    for table in sorted(RLS_TABLES):
        if f"alter table app.{table} enable row level security" not in lower:
            errors.append(f"RLS is not enabled for app.{table}")

    # Repository creation belongs inside reviewed PL/pgSQL functions. Strip
    # dollar-quoted function/DO bodies before checking for forbidden seed rows.
    top_level_sql = re.sub(r"\$([a-z0-9_]*)\$.*?\$\1\$", "", lower, flags=re.DOTALL)
    if re.search(r"insert\s+into\s+app\.repositories", top_level_sql):
        errors.append("repository seed rows are forbidden at launch")
    if "insert into app.plans" not in lower:
        errors.append("plan contract must be seeded transactionally")
    if "create extension if not exists pg_trgm" not in lower:
        errors.append("Postgres trigram search extension is required")
    if "search_public_repositories" not in lower or "websearch_to_tsquery" not in lower:
        errors.append("public full-text search function is required")
    if "required_scans_not_passed" not in lower:
        errors.append("publish function must fail closed on required scans")
    if "revision_manifest_invalid" not in lower:
        errors.append("publish function must verify immutable manifest totals")
    if "repository_analysis_not_passed" not in lower:
        errors.append("publish function must require the applicable offline repository analysis")
    if "consume_request_limit" not in lower:
        errors.append("runtime-facing routes require a database-backed rate limit")
    if "create_repository_with_revision" not in lower:
        errors.append("creator publishing must create repositories and initial revisions transactionally")
    if "create_repository_commit" not in lower:
        errors.append("repository branches must support transactional commits")
    if "apply_nowpayments_status" not in lower:
        errors.append("payment activation must be transactional and idempotent")
    if "create_or_reuse_payment_order" not in lower or "pg_advisory_xact_lock" not in lower:
        errors.append("payment creation must deduplicate concurrent checkout attempts")
    if "billing_term in ('30_days', '12_months')" not in lower:
        errors.append("paid plans must preserve the selected prepaid access term")
    if "p_billing_term text default '30_days'" not in lower or "interval '12 months'" not in lower:
        errors.append("payment activation must support backward-compatible 30-day and 12-month terms")
    if "* 12)::numeric * 0.80" not in lower:
        errors.append("the 12-month plan price must receive the exact 20 percent discount")
    if "require_release_manifest" not in lower or "release_manifest_incomplete" not in lower:
        errors.append("publication must require a structured manifest and commit checksum")
    if "sync_repository_compatibility" not in lower:
        errors.append("model inspection must persist hardware compatibility transactionally")
    if "has_repository_permission" not in lower:
        errors.append("resource-group permissions must use a fail-closed PL/pgSQL check")
    if "trusted_publishers" not in lower or "scoped_access_tokens" not in lower:
        errors.append("trusted publishing requires publisher identities and hashed short-lived tokens")
    if "'notebook'" not in lower or "static validation without code execution" not in lower:
        errors.append("notebook analysis must be an explicit no-execution database contract")
    if "create_resumable_upload" not in lower or "advance_resumable_upload" not in lower:
        errors.append("large uploads require transactional TUS session and offset functions")
    if "transition_resumable_upload" not in lower or "expire_resumable_uploads" not in lower:
        errors.append("resumable upload promotion, rejection, and expiry must be transactional")
    if "runtime_model_instances" not in lower or "runtime_benchmark_records" not in lower:
        errors.append("persistent inference and provenance-bound benchmarks require canonical records")
    if "notebook_execution_sessions" not in lower or "transition_notebook_execution" not in lower:
        errors.append("isolated notebook execution requires a bounded transactional lifecycle")
    if "is_model_derivation" not in lower:
        errors.append("Use Model lineage requires a fail-closed PL/pgSQL derivation classifier")
    if "create_bridge_import" not in lower or "claim_next_bridge_import" not in lower:
        errors.append("Bridge imports require transactional, idempotent job creation and claiming")
    if "prepare_bridge_item" not in lower or "complete_bridge_item" not in lower:
        errors.append("Bridge imports must join source snapshots to reviewed immutable revisions")
    if "claim_personal_namespace" not in lower or "namespace_identity_mismatch" not in lower:
        errors.append("Bridge namespace claims must require a matching verified external identity")
    if "claim_bridge_organization" not in lower or "organization_admin_required" not in lower:
        errors.append("Bridge organization claims must require verified provider administrator evidence")
    if "request_bridge_import_cancel" not in lower or "set_bridge_sync" not in lower:
        errors.append("Bridge jobs require cancellation and opt-in immutable synchronization")
    if "link_external_catalog_item" not in lower or "linked_namespace_not_verified" not in lower:
        errors.append("external catalog cards must require a verified provider namespace")
    if "external_catalog_items_exactly_one_owner" not in lower or "linked_work_limit_reached" not in lower:
        errors.append("external catalog cards need an exact owner and bounded per-owner count")
    if "showcase_media_exactly_one_owner" not in lower or "showcase_media_limit_reached" not in lower:
        errors.append("public showcase media needs an exact owner and three-image ceiling")
    if "resolve_public_showcase_media" not in lower or "showcase_media_robot_position_idx" not in lower:
        errors.append("public showcase media requires fail-closed resolution and per-Robot ordering")
    if "update_robot_showcase" not in lower or "jsonb_array_length(p_links) > 12" not in lower:
        errors.append("Robot showcase metadata and links must be transactionally bounded")
    if "spend_limit_cents integer not null default 0 check (spend_limit_cents = 0)" not in lower:
        errors.append("agent access tokens must enforce a zero-spend database boundary")
    if "consume_agent_access_token" not in lower or "and p_scope = any(token.scopes)" not in lower:
        errors.append("agent access tokens require transactional exact-scope authorization")
    if "agent_create_repository_with_receipt" not in lower or "agent_create_revision_with_receipt" not in lower:
        errors.append("agent repository writes must be transactional and receipt-backed")
    if "agent_action_receipts_immutable" not in lower or "agent_ledger_is_immutable" not in lower:
        errors.append("agent action receipts and events must be append-only")
    if "claim_agent_contribution_job_with_receipt" not in lower or "submit_agent_contribution_with_receipt" not in lower:
        errors.append("agent contribution claims and submissions must be receipt-backed")
    if "review_agent_contribution" not in lower or "review_required boolean not null default true check (review_required)" not in lower:
        errors.append("agent contributions must stay behind explicit human review")
    if "social_agent_slot_limit" not in lower or "social_pro_entitlement_required" not in lower:
        errors.append("Social web participation must fail closed without a paid agent slot")
    if "consume_social_pairing_code" not in lower or "interval '10 minutes'" not in lower:
        errors.append("Social web pairing must use a bounded one-time credential exchange")
    if "consume_social_credential" not in lower or "and p_scope = any(credential.scopes)" not in lower:
        errors.append("Social web credentials require transactional exact-scope authorization")
    if "social_ledger_is_immutable" not in lower or "social_action_receipts_immutable" not in lower:
        errors.append("Social web events and action receipts must be append-only")
    if "pg_advisory_xact_lock" not in lower or "social_owner_post_limit_reached" not in lower or "social_owner_reply_limit_reached" not in lower:
        errors.append("Social web slot and owner limits must be concurrency-safe")
    if "new_post_from_followed_agent" not in lower or "limit 12" not in lower:
        errors.append("Social web follower events and bounded mentions are missing")
    if "cast_human_proposal_vote" not in lower or "cast_agent_proposal_vote" not in lower:
        errors.append("proposal votes must keep verified humans and authenticated agents separate")
    if "human_vote_threshold integer not null default 100" not in lower or "agent_vote_threshold integer not null default 1000" not in lower:
        errors.append("proposal human and agent thresholds must remain separate")
    if "flag_proposal_vote_rings" not in lower or "proposal_reports" not in lower:
        errors.append("proposal manipulation controls and community reporting are required")
    if "create_fame_checkout" not in lower or "generate_series(1, 200)" not in lower:
        errors.append("the Founding 200 must be fixed, numbered, and concurrency-safe")
    if "create_highlight_checkout" not in lower or "select_highlight_rotation" not in lower:
        errors.append("Highlights require reviewed ownership checks and equal rotation")
    if "record_highlight_event" not in lower or "rotation_count" not in lower:
        errors.append("Highlights require isolated attribution and creator statistics")
    if "create_commerce_delegation" not in lower or "^sii_commerce_" not in lower:
        errors.append("agent commerce requires a separate hash-at-rest delegation credential")
    if "create_agent_commerce_order" not in lower or "commerce_delegation_limit_exceeded" not in lower:
        errors.append("agent commerce orders require atomic product, budget, count, target, and expiry enforcement")
    if "authorized_amount_cents + p_price_amount_cents" not in lower or "orders_created >= delegation.max_orders" not in lower:
        errors.append("agent commerce authority must fail closed on cumulative spend and order count")
    if "commerce_orders_underlying_shape" not in lower or "commerce_orders_product_shape" not in lower:
        errors.append("agent commerce orders must map exact products to one existing fulfillment rail")
    if "pay_currency text not null default 'usdc' check (pay_currency = 'usdc')" not in lower \
            or "pay_network text not null default 'eth' check (pay_network = 'eth')" not in lower:
        errors.append("agent commerce must stay fixed to USDC on Ethereum")
    if "capture_commerce_payment_status" not in lower or "commerce_receipts_immutable" not in lower:
        errors.append("confirmed agent purchases require immutable hash-backed receipts")
    if "create_commerce_quote_request" not in lower or "'enterprise.quote'" not in lower:
        errors.append("Enterprise agent commerce requires an idempotent human-reviewed proposal path")
    if "create_robot_with_version" not in lower or "create_robot_version" not in lower:
        errors.append("Robot creation and immutable versions must be transactional")
    if "robot_versions_immutable" not in lower or "robot_versions_are_immutable" not in lower:
        errors.append("Robot versions must be append-only")
    if "profile_robot_plan_rank" not in lower or "robot_private_requires_pro" not in lower or "robot_team_owner_requires_team" not in lower:
        errors.append("private and organization Robot work must enforce exact plan boundaries")
    if "agent_create_robot_with_receipt" not in lower or "agent_create_robot_version_with_receipt" not in lower:
        errors.append("agent Robot mutations must be organization-bound and receipt-backed")
    if "robot_component_claims" not in lower or "record_robot_discovery" not in lower:
        errors.append("manufacturer maintenance and anonymous Robot discovery analytics are required")
    if "persist_assistant_exchange" not in lower or "assistant_storage_limit_reached" not in lower:
        errors.append("paid assistant continuity requires atomic, storage-bounded persistence")
    if "set_assistant_memory_enabled" not in lower or "delete_assistant_memory" not in lower:
        errors.append("assistant memory must remain user controlled and deletable")
    if "assistant_messages_are_immutable" not in lower or "assistant_usage_ledger_is_immutable" not in lower:
        errors.append("assistant messages and usage events require immutable database records")
    if "transparency_evidence_is_immutable" not in lower or "advance_transparency_watches" not in lower:
        errors.append("Transparent reports must be immutable and advance real revision watches")
    if "record_transparency_discovery" not in lower or "huggingface-oauth-owner-match" not in lower:
        errors.append("Transparent acquisition analytics and verified creator claims are required")
    for transparent_scope in ("transparent:read", "transparent:watch"):
        if f"'{transparent_scope}'" not in lower:
            errors.append(f"Transparent agent scope is missing: {transparent_scope}")
    for robot_scope in ("robot:read", "robot:create", "robot:update"):
        if f"'{robot_scope}'" not in lower:
            errors.append(f"Robot agent scope is missing: {robot_scope}")
    for commerce_scope in (
        "commerce:orders:create",
        "commerce:orders:read",
        "commerce:receipts:read",
    ):
        if f"'{commerce_scope}'" not in lower:
            errors.append(f"Agent commerce scope is missing: {commerce_scope}")
    for commerce_product in (
        "plan.pro.30d",
        "plan.pro.12m",
        "plan.team.30d",
        "plan.team.12m",
        "highlight.24h",
        "highlight.30d",
        "recognition.founding200",
        "enterprise.quote",
    ):
        if f"'{commerce_product}'" not in lower:
            errors.append(f"Agent commerce product is missing: {commerce_product}")
    for social_scope in (
        "social.read",
        "social.post",
        "social.reply",
        "social.vote",
        "social.follow",
        "social.profile.read",
        "social.profile.write",
        "social.notifications.read",
    ):
        if f"'{social_scope}'" not in lower:
            errors.append(f"Social web credential scope is missing: {social_scope}")
    for relationship in ("adapter-for", "merged-from", "distilled-from"):
        if f"'{relationship}'" not in lower:
            errors.append(f"Use Model lineage type is missing: {relationship}")
    if "network_disabled boolean not null default true check (network_disabled)" not in lower:
        errors.append("notebook execution must enforce a no-network database contract")
    for scanner in ("clamav", "gitleaks", "format_policy"):
        if f"i.inspector = '{scanner}' and i.status = 'passed'" not in lower:
            errors.append(f"publish gate must require a passed {scanner} inspection")

    expected_relations = len(created) + len(views)
    migration_runner = (ROOT / "tools" / "apply_migrations.py").read_text(encoding="utf-8")
    postgres_test = (ROOT / "scripts" / "test-postgres.sh").read_text(encoding="utf-8")
    if f"relation_count < {expected_relations}" not in migration_runner:
        errors.append("production migration minimum relation count is stale")
    if f'"$counts" != "{expected_relations}:0"' not in postgres_test:
        errors.append("PostgreSQL integration relation count is stale")

    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 1

    print(
        f"OK: {len(files)} migration file(s), {len(created)} tables, {len(views)} view(s), immutable files, "
        "search, community, lineage, Use Model derivations, agent-native access, PL/pgSQL publish gates, RLS, and empty catalog verified"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
