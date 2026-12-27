CREATE TYPE "public"."audience_member_state" AS ENUM('pending_add', 'pending_replace', 'sent', 'pending_remove', 'refused');--> statement-breakpoint
CREATE TYPE "public"."audience_permission_kind" AS ENUM('ads_use', 'google_first_party');--> statement-breakpoint
CREATE TYPE "public"."audience_sync_failure" AS ENUM('signed_out', 'no_permission', 'terms_not_accepted', 'account_closed', 'too_many_audiences', 'blocked', 'in_use', 'not_eligible', 'refused', 'no_answer');--> statement-breakpoint
CREATE TYPE "public"."audience_sync_kind" AS ENUM('first', 'daily', 'change', 'manual', 'repair');--> statement-breakpoint
CREATE TYPE "public"."audience_sync_status" AS ENUM('running', 'finished', 'failed');--> statement-breakpoint
CREATE TYPE "public"."audience_target_status" AS ENUM('making', 'matching', 'ready', 'too_small', 'failed');--> statement-breakpoint
CREATE TYPE "public"."digest_status" AS ENUM('open', 'posting', 'posted', 'failed');--> statement-breakpoint
CREATE TYPE "public"."enrollment_status" AS ENUM('queued', 'active', 'finished', 'stopped', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."send_status" AS ENUM('sending', 'sent', 'not_sent', 'refused', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."step_result_status" AS ENUM('open', 'passed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."workflow_branch" AS ENUM('yes', 'no');--> statement-breakpoint
CREATE TYPE "public"."workflow_resource" AS ENUM('list', 'audience', 'hubspot', 'slack');--> statement-breakpoint
CREATE TYPE "public"."workflow_start_kind" AS ENUM('lead_joins_list', 'value_found', 'lookup_finds_nothing', 'schedule', 'by_hand');--> statement-breakpoint
CREATE TYPE "public"."workflow_test_status" AS ENUM('running', 'finished', 'failed');--> statement-breakpoint
CREATE TYPE "public"."notice_kind" AS ENUM('run_finished', 'run_paused', 'failure', 'low_credits');--> statement-breakpoint
CREATE TYPE "public"."payment_kind" AS ENUM('plan', 'plan_start', 'plan_change', 'credits');--> statement-breakpoint
CREATE TYPE "public"."connection_status" AS ENUM('connected', 'signed_out', 'closing', 'closed');--> statement-breakpoint
CREATE TYPE "public"."platform" AS ENUM('linkedin', 'meta', 'google_ads', 'hubspot', 'slack');--> statement-breakpoint
CREATE TYPE "public"."sign_in_status" AS ENUM('started', 'exchanging', 'choosing', 'finished', 'failed');--> statement-breakpoint
CREATE TYPE "public"."data_kind" AS ENUM('live', 'sample');--> statement-breakpoint
CREATE TYPE "public"."data_source_problem" AS ENUM('balance_empty', 'daily_cap', 'token_rejected');--> statement-breakpoint
CREATE TYPE "public"."event_kind" AS ENUM('lead_joined_list', 'lead_left_list', 'value_found', 'lookup_found_nothing', 'run_finished', 'run_paused', 'workflow_failed');--> statement-breakpoint
CREATE TYPE "public"."person_key_kind" AS ENUM('linkedin', 'email', 'name_domain', 'name_company');--> statement-breakpoint
CREATE TYPE "public"."build_status" AS ENUM('running', 'finished', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."search_status" AS ENUM('counting', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."lead_field" AS ENUM('name', 'company', 'job_title', 'company_domain', 'country', 'industry', 'company_size', 'linkedin_url', 'work_email', 'phone');--> statement-breakpoint
CREATE TYPE "public"."list_source" AS ENUM('csv', 'people_search', 'leads');--> statement-breakpoint
CREATE TABLE "audience_additions" (
	"audience_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audience_additions_audience_id_row_id_workflow_id_pk" PRIMARY KEY("audience_id","row_id","workflow_id")
);
--> statement-breakpoint
CREATE TABLE "audience_members" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"target_id" uuid NOT NULL,
	"member_key" text NOT NULL,
	"identifiers" text[] NOT NULL,
	"state" "audience_member_state" NOT NULL,
	"details" text,
	"details_hash" text,
	"sent_details" text,
	"seen_in" uuid NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "audience_members_targetId_memberKey_unique" UNIQUE("target_id","member_key"),
	CONSTRAINT "audience_members_sent" CHECK ("audience_members"."state" not in ('sent', 'pending_replace', 'pending_remove') or "audience_members"."sent_details" is not null)
);
--> statement-breakpoint
CREATE TABLE "audience_permissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"audience_id" uuid,
	"audience_name" text NOT NULL,
	"kind" "audience_permission_kind" NOT NULL,
	"wording" text NOT NULL,
	"platforms" "platform"[] NOT NULL,
	"matched_by" text[] NOT NULL,
	"given_by" text NOT NULL,
	"given_by_name" text NOT NULL,
	"given_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audience_syncs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"target_id" uuid NOT NULL,
	"kind" "audience_sync_kind" NOT NULL,
	"revision" integer NOT NULL,
	"status" "audience_sync_status" DEFAULT 'running' NOT NULL,
	"failure" "audience_sync_failure",
	"planned_count" integer,
	"added_count" integer DEFAULT 0 NOT NULL,
	"removed_count" integer DEFAULT 0 NOT NULL,
	"refused_count" integer DEFAULT 0 NOT NULL,
	"without_details_count" integer DEFAULT 0 NOT NULL,
	"external_request_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "audience_syncs_finished" CHECK (("audience_syncs"."status" = 'running') = ("audience_syncs"."finished_at" is null)),
	CONSTRAINT "audience_syncs_failure" CHECK (("audience_syncs"."status" = 'failed') = ("audience_syncs"."failure" is not null))
);
--> statement-breakpoint
CREATE TABLE "audience_targets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"audience_id" uuid NOT NULL,
	"platform" "platform" NOT NULL,
	"external_account_id" text NOT NULL,
	"external_audience_id" text,
	"make_started_at" timestamp with time zone,
	"status" "audience_target_status" DEFAULT 'making' NOT NULL,
	"failure" "audience_sync_failure",
	"requested_revision" integer DEFAULT 1 NOT NULL,
	"requested_kind" "audience_sync_kind" DEFAULT 'first' NOT NULL,
	"synced_revision" integer DEFAULT 0 NOT NULL,
	"list_read_at" timestamp with time zone,
	"lead_count" integer DEFAULT 0 NOT NULL,
	"usable_count" integer DEFAULT 0 NOT NULL,
	"matched_count" integer,
	"is_matched_exact" boolean,
	"waiting_since" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"remove_failure" "audience_sync_failure",
	"gone_at" timestamp with time zone,
	CONSTRAINT "audience_targets_platform" CHECK ("audience_targets"."platform" in ('linkedin', 'meta', 'google_ads')),
	CONSTRAINT "audience_targets_failure" CHECK (("audience_targets"."status" = 'failed') = ("audience_targets"."failure" is not null)),
	CONSTRAINT "audience_targets_revision" CHECK ("audience_targets"."synced_revision" <= "audience_targets"."requested_revision"),
	CONSTRAINT "audience_targets_counts" CHECK ("audience_targets"."usable_count" between 0 and "audience_targets"."lead_count" and ("audience_targets"."matched_count" is null or "audience_targets"."matched_count" >= 0))
);
--> statement-breakpoint
CREATE TABLE "audiences" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"sheet_id" uuid,
	"name" text NOT NULL,
	"matches_name" boolean NOT NULL,
	"matches_email" boolean NOT NULL,
	"matches_phone" boolean NOT NULL,
	"daily_minute" integer NOT NULL,
	"next_check_at" timestamp with time zone NOT NULL,
	"paused_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "audiences_requestId_unique" UNIQUE("request_id"),
	CONSTRAINT "audiences_workspaceId_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "audiences_matches" CHECK ("audiences"."matches_name" or "audiences"."matches_email" or "audiences"."matches_phone"),
	CONSTRAINT "audiences_minute" CHECK ("audiences"."daily_minute" between 0 and 1439),
	CONSTRAINT "audiences_name_length" CHECK (char_length("audiences"."name") between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workflow_batches" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"event_id" uuid,
	"scheduled_for" timestamp with time zone,
	"request_id" uuid,
	"depth" integer DEFAULT 0 NOT NULL,
	"lead_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_batches_workflowId_eventId_unique" UNIQUE("workflow_id","event_id"),
	CONSTRAINT "workflow_batches_workflowId_scheduledFor_unique" UNIQUE("workflow_id","scheduled_for"),
	CONSTRAINT "workflow_batches_workflowId_requestId_unique" UNIQUE("workflow_id","request_id"),
	CONSTRAINT "workflow_batches_cause" CHECK (num_nonnulls("workflow_batches"."event_id", "workflow_batches"."scheduled_for", "workflow_batches"."request_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "workflow_digests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"step_id" uuid NOT NULL,
	"status" "digest_status" DEFAULT 'open' NOT NULL,
	"last_lead_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "workflow_enrollments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"sheet_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"status" "enrollment_status" DEFAULT 'queued' NOT NULL,
	"current_step_id" uuid,
	"wake_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "workflow_enrollments_batchId_rowId_unique" UNIQUE("batch_id","row_id"),
	CONSTRAINT "workflow_enrollments_finished" CHECK (("workflow_enrollments"."status" in ('finished', 'stopped', 'cancelled')) = ("workflow_enrollments"."finished_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "workflow_lookups" (
	"step_result_id" uuid PRIMARY KEY NOT NULL,
	"sheet_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"output" "output_kind" NOT NULL,
	"run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_runs" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"workflow_id" uuid,
	"step_id" uuid NOT NULL,
	"test_id" uuid,
	"depth" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_sends" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"step_result_id" uuid,
	"digest_id" uuid,
	"attempt" integer NOT NULL,
	"status" "send_status" DEFAULT 'sending' NOT NULL,
	"http_status" integer,
	"remote_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	CONSTRAINT "workflow_sends_stepResultId_attempt_unique" UNIQUE("step_result_id","attempt"),
	CONSTRAINT "workflow_sends_digestId_attempt_unique" UNIQUE("digest_id","attempt"),
	CONSTRAINT "workflow_sends_owner" CHECK (num_nonnulls("workflow_sends"."step_result_id", "workflow_sends"."digest_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "workflow_step_results" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"step_id" uuid NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"status" "step_result_status" DEFAULT 'open' NOT NULL,
	"branch" "workflow_branch",
	"outcome" text,
	"failure_code" text,
	"failure_detail" jsonb,
	"digest_id" uuid,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "workflow_step_results_enrollmentId_stepId_unique" UNIQUE("enrollment_id","step_id"),
	CONSTRAINT "workflow_step_results_failure" CHECK (("workflow_step_results"."status" = 'failed') = ("workflow_step_results"."failure_code" is not null)),
	CONSTRAINT "workflow_step_results_finished" CHECK (("workflow_step_results"."status" = 'open') = ("workflow_step_results"."finished_at" is null))
);
--> statement-breakpoint
CREATE TABLE "workflow_test_steps" (
	"test_id" uuid NOT NULL,
	"step_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"outcome" text NOT NULL,
	"branch" "workflow_branch",
	"decided_by_rule_id" uuid,
	"run_id" uuid,
	CONSTRAINT "workflow_test_steps_test_id_step_id_pk" PRIMARY KEY("test_id","step_id"),
	CONSTRAINT "workflow_test_steps_testId_ordinal_unique" UNIQUE("test_id","ordinal")
);
--> statement-breakpoint
CREATE TABLE "workflow_tests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"workflow_id" uuid,
	"request_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"definition" jsonb NOT NULL,
	"sheet_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"status" "workflow_test_status" DEFAULT 'running' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "workflow_tests_workspaceId_requestId_unique" UNIQUE("workspace_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "workflow_uses" (
	"version_id" uuid NOT NULL,
	"resource" "workflow_resource" NOT NULL,
	"resource_id" text DEFAULT '' NOT NULL,
	CONSTRAINT "workflow_uses_version_id_resource_resource_id_pk" PRIMARY KEY("version_id","resource","resource_id")
);
--> statement-breakpoint
CREATE TABLE "workflow_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"definition" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_versions_workflowId_number_unique" UNIQUE("workflow_id","number"),
	CONSTRAINT "workflow_versions_workflowId_id_unique" UNIQUE("workflow_id","id")
);
--> statement-breakpoint
CREATE TABLE "workflows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"current_version" integer DEFAULT 1 NOT NULL,
	"enabled_since" timestamp with time zone,
	"start_kind" "workflow_start_kind" NOT NULL,
	"start_sheet_id" uuid,
	"start_output" "output_kind",
	"next_start_at" timestamp with time zone,
	"last_start_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "workflows_workspaceId_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "workflows_name" CHECK (char_length("workflows"."name") between 1 and 200),
	CONSTRAINT "workflows_schedule" CHECK (("workflows"."next_start_at" is not null) = ("workflows"."start_kind" = 'schedule' and "workflows"."enabled_since" is not null and "workflows"."deleted_at" is null))
);
--> statement-breakpoint
CREATE TABLE "billing_accounts" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"stripe_subscription_id" text,
	"subscription_status" text,
	"plan_key" text,
	"current_period_end" timestamp with time zone,
	"cancels_at" timestamp with time zone,
	"payment_method_id" text,
	"payment_method_type" text,
	"card_brand" text,
	"card_last_four" text,
	"open_invoice_id" text,
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_accounts_stripeCustomerId_unique" UNIQUE("stripe_customer_id"),
	CONSTRAINT "billing_accounts_stripeSubscriptionId_unique" UNIQUE("stripe_subscription_id"),
	CONSTRAINT "billing_accounts_subscription" CHECK (("billing_accounts"."stripe_subscription_id" is null) = ("billing_accounts"."subscription_status" is null))
);
--> statement-breakpoint
CREATE TABLE "credit_months" (
	"workspace_id" uuid NOT NULL,
	"month" date NOT NULL,
	"monthly_micros" bigint,
	"search_spent_micros" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "credit_months_workspace_id_month_pk" PRIMARY KEY("workspace_id","month"),
	CONSTRAINT "credit_months_month" CHECK (extract(day from "credit_months"."month") = 1),
	CONSTRAINT "credit_months_money" CHECK (coalesce("credit_months"."monthly_micros", 0) >= 0 and "credit_months"."search_spent_micros" >= 0)
);
--> statement-breakpoint
CREATE TABLE "email_choices" (
	"workspace_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"run_finished" boolean DEFAULT false NOT NULL,
	"run_paused" boolean DEFAULT true NOT NULL,
	"failure" boolean DEFAULT true NOT NULL,
	"low_credits" boolean DEFAULT true NOT NULL,
	CONSTRAINT "email_choices_workspace_id_clerk_user_id_pk" PRIMARY KEY("workspace_id","clerk_user_id")
);
--> statement-breakpoint
CREATE TABLE "notice_emails" (
	"notice_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notice_emails_notice_id_clerk_user_id_pk" PRIMARY KEY("notice_id","clerk_user_id")
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "notice_kind" NOT NULL,
	"key" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "notices_workspaceId_key_unique" UNIQUE("workspace_id","key")
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"stripe_invoice_id" text NOT NULL,
	"kind" "payment_kind" NOT NULL,
	"month" date,
	"plan_key" text,
	"plan_name" text,
	"previous_plan_name" text,
	"credit_micros" bigint NOT NULL,
	"reversed_micros" bigint DEFAULT 0 NOT NULL,
	"amount_paid" bigint NOT NULL,
	"amount_refunded" bigint DEFAULT 0 NOT NULL,
	"currency" text NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_stripeInvoiceId_unique" UNIQUE("stripe_invoice_id"),
	CONSTRAINT "payments_month" CHECK (("payments"."kind" = 'credits') = ("payments"."month" is null)),
	CONSTRAINT "payments_month_start" CHECK (extract(day from "payments"."month") = 1),
	CONSTRAINT "payments_plan" CHECK (("payments"."kind" = 'credits') = ("payments"."plan_key" is null)),
	CONSTRAINT "payments_credits" CHECK ("payments"."credit_micros" >= 0 and "payments"."reversed_micros" between 0 and "payments"."credit_micros")
);
--> statement-breakpoint
CREATE TABLE "stripe_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"object_id" text NOT NULL,
	"customer_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connection_sign_ins" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"platform" "platform" NOT NULL,
	"status" "sign_in_status" DEFAULT 'started' NOT NULL,
	"state_hash" text NOT NULL,
	"code_verifier" text,
	"return_to" text NOT NULL,
	"external_user_id" text,
	"external_user_name" text,
	"scopes" text[],
	"access_token" text,
	"refresh_token" text,
	"access_token_expires_at" timestamp with time zone,
	"sign_in_ends_at" timestamp with time zone,
	"connection_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "connection_sign_ins_stateHash_unique" UNIQUE("state_hash"),
	CONSTRAINT "connection_sign_ins_choosing" CHECK (("connection_sign_ins"."status" = 'choosing') = ("connection_sign_ins"."access_token" is not null))
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"platform" "platform" NOT NULL,
	"status" "connection_status" DEFAULT 'connected' NOT NULL,
	"external_account_id" text NOT NULL,
	"external_account_name" text NOT NULL,
	"currency" text,
	"login_account_id" text,
	"external_user_id" text NOT NULL,
	"external_user_name" text,
	"scopes" text[] NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"access_token_expires_at" timestamp with time zone,
	"sign_in_ends_at" timestamp with time zone,
	"token_version" integer DEFAULT 1 NOT NULL,
	"refresh_claimed_until" timestamp with time zone,
	"blocked_until" timestamp with time zone,
	"signed_out_at" timestamp with time zone,
	"connected_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "connections_workspaceId_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "connections_token" CHECK ("connections"."status" <> 'connected' or "connections"."access_token" is not null),
	CONSTRAINT "connections_wiped" CHECK ("connections"."status" <> 'closed' or ("connections"."access_token" is null and "connections"."refresh_token" is null)),
	CONSTRAINT "connections_signed_out" CHECK (("connections"."status" = 'signed_out') = ("connections"."signed_out_at" is not null) or "connections"."status" in ('closing', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "data_source" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"data_kind" "data_kind",
	"mode" text NOT NULL,
	"problem" "data_source_problem",
	"problem_at" timestamp with time zone,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "data_source_single" CHECK ("data_source"."id" = 1),
	CONSTRAINT "data_source_problem_at" CHECK (("data_source"."problem" is null) = ("data_source"."problem_at" is null))
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "event_kind" NOT NULL,
	"sheet_id" uuid,
	"row_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"output" "output_kind",
	"verification" "verification",
	"run_id" uuid,
	"workflow_id" uuid,
	"step_id" uuid,
	"depth" integer DEFAULT 0 NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	CONSTRAINT "events_rows" CHECK (cardinality("events"."row_ids") <= 500),
	CONSTRAINT "events_depth" CHECK ("events"."depth" >= 0)
);
--> statement-breakpoint
CREATE TABLE "do_not_contact" (
	"workspace_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"kind" "person_key_kind" NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "do_not_contact_workspace_id_kind_key_pk" PRIMARY KEY("workspace_id","kind","key")
);
--> statement-breakpoint
CREATE TABLE "email_checks" (
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"verification" "verification" NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_checks_workspace_id_email_pk" PRIMARY KEY("workspace_id","email")
);
--> statement-breakpoint
CREATE TABLE "lead_changes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "lead_changes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"sheet_id" uuid NOT NULL,
	"row_id" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"row_id" uuid PRIMARY KEY NOT NULL,
	"sheet_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"name" text,
	"company" text,
	"job_title" text,
	"company_domain" text,
	"country" text,
	"industry" text,
	"company_size" integer,
	"linkedin_url" text,
	"work_email" text,
	"phone" text,
	"is_email_verified" boolean DEFAULT false NOT NULL,
	"indexed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_list_leads" (
	"sheet_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"source_row_id" uuid NOT NULL,
	CONSTRAINT "live_list_leads_sheet_id_person_id_pk" PRIMARY KEY("sheet_id","person_id"),
	CONSTRAINT "live_list_leads_rowId_unique" UNIQUE("row_id")
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_workspaceId_id_unique" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "person_keys" (
	"workspace_id" uuid NOT NULL,
	"kind" "person_key_kind" NOT NULL,
	"key" text NOT NULL,
	"person_id" uuid NOT NULL,
	CONSTRAINT "person_keys_workspace_id_kind_key_pk" PRIMARY KEY("workspace_id","kind","key")
);
--> statement-breakpoint
CREATE TABLE "sheet_stats" (
	"sheet_id" uuid PRIMARY KEY NOT NULL,
	"lead_count" integer NOT NULL,
	"email_count" integer,
	"changed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "list_builds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"sheet_id" uuid NOT NULL,
	"rules" jsonb NOT NULL,
	"leave_out_known" boolean NOT NULL,
	"leave_out_do_not_contact" boolean NOT NULL,
	"requested_count" integer NOT NULL,
	"added_count" integer DEFAULT 0 NOT NULL,
	"price_micros" bigint NOT NULL,
	"usage_month" date NOT NULL,
	"reserved_micros" bigint NOT NULL,
	"spent_micros" bigint DEFAULT 0 NOT NULL,
	"status" "build_status" DEFAULT 'running' NOT NULL,
	"branch" integer DEFAULT 0 NOT NULL,
	"page" integer DEFAULT 1 NOT NULL,
	"pages_read" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "list_builds_requestId_unique" UNIQUE("request_id"),
	CONSTRAINT "list_builds_count" CHECK ("list_builds"."requested_count" between 1 and 10000 and "list_builds"."added_count" between 0 and "list_builds"."requested_count"),
	CONSTRAINT "list_builds_money" CHECK ("list_builds"."spent_micros" = "list_builds"."added_count" * "list_builds"."price_micros" and "list_builds"."reserved_micros" >= 0),
	CONSTRAINT "list_builds_month" CHECK (extract(day from "list_builds"."usage_month") = 1),
	CONSTRAINT "list_builds_closed" CHECK ("list_builds"."status" = 'running' or "list_builds"."reserved_micros" = 0)
);
--> statement-breakpoint
CREATE TABLE "people_searches" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"query_hash" text NOT NULL,
	"rules" jsonb NOT NULL,
	"status" "search_status" DEFAULT 'counting' NOT NULL,
	"match_count" integer,
	"is_exact" boolean,
	"sample" jsonb,
	"advice" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "people_searches_done" CHECK ("people_searches"."status" <> 'done' or ("people_searches"."match_count" is not null and "people_searches"."sample" is not null))
);
--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_workspaceId_id_unique" UNIQUE("workspace_id","id");--> statement-breakpoint
ALTER TABLE "import_rejections" ADD COLUMN "summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "import_rejections" ALTER COLUMN "summary" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "import_rejections" ADD COLUMN "values" jsonb;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "request_id" uuid DEFAULT uuidv7() NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "request_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "columns" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "columns" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "sheet_columns" ADD COLUMN "field" "lead_field";--> statement-breakpoint
ALTER TABLE "sheet_rows" ADD COLUMN "lead_id" uuid DEFAULT uuidv7() NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "source" "list_source" DEFAULT 'csv' NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "is_live" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "rules" jsonb;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "default_run_limit_micros" bigint DEFAULT 500000 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "default_lead_limit_micros" bigint DEFAULT 25000;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "purge_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "audience_additions" ADD CONSTRAINT "audience_additions_audience_id_audiences_id_fk" FOREIGN KEY ("audience_id") REFERENCES "public"."audiences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audience_additions" ADD CONSTRAINT "audience_additions_row_id_sheet_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "public"."sheet_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audience_members" ADD CONSTRAINT "audience_members_target_id_audience_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."audience_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audience_permissions" ADD CONSTRAINT "audience_permissions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audience_permissions" ADD CONSTRAINT "audience_permissions_audience_id_audiences_id_fk" FOREIGN KEY ("audience_id") REFERENCES "public"."audiences"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audience_syncs" ADD CONSTRAINT "audience_syncs_target_id_audience_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."audience_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audience_targets" ADD CONSTRAINT "audience_targets_workspace_id_audience_id_audiences_workspace_id_id_fk" FOREIGN KEY ("workspace_id","audience_id") REFERENCES "public"."audiences"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audiences" ADD CONSTRAINT "audiences_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audiences" ADD CONSTRAINT "audiences_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE set null ("sheet_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_batches" ADD CONSTRAINT "workflow_batches_workflow_id_version_id_workflow_versions_workflow_id_id_fk" FOREIGN KEY ("workflow_id","version_id") REFERENCES "public"."workflow_versions"("workflow_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_digests" ADD CONSTRAINT "workflow_digests_workflow_id_version_id_workflow_versions_workflow_id_id_fk" FOREIGN KEY ("workflow_id","version_id") REFERENCES "public"."workflow_versions"("workflow_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_enrollments" ADD CONSTRAINT "workflow_enrollments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_enrollments" ADD CONSTRAINT "workflow_enrollments_batch_id_workflow_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."workflow_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_enrollments" ADD CONSTRAINT "workflow_enrollments_workspace_id_workflow_id_workflows_workspace_id_id_fk" FOREIGN KEY ("workspace_id","workflow_id") REFERENCES "public"."workflows"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_enrollments" ADD CONSTRAINT "workflow_enrollments_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_enrollments" ADD CONSTRAINT "workflow_enrollments_workflow_id_version_id_workflow_versions_workflow_id_id_fk" FOREIGN KEY ("workflow_id","version_id") REFERENCES "public"."workflow_versions"("workflow_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_enrollments" ADD CONSTRAINT "workflow_enrollments_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_lookups" ADD CONSTRAINT "workflow_lookups_step_result_id_workflow_step_results_id_fk" FOREIGN KEY ("step_result_id") REFERENCES "public"."workflow_step_results"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_lookups" ADD CONSTRAINT "workflow_lookups_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_test_id_workflow_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."workflow_tests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_sends" ADD CONSTRAINT "workflow_sends_step_result_id_workflow_step_results_id_fk" FOREIGN KEY ("step_result_id") REFERENCES "public"."workflow_step_results"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_sends" ADD CONSTRAINT "workflow_sends_digest_id_workflow_digests_id_fk" FOREIGN KEY ("digest_id") REFERENCES "public"."workflow_digests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_step_results" ADD CONSTRAINT "workflow_step_results_enrollment_id_workflow_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."workflow_enrollments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_step_results" ADD CONSTRAINT "workflow_step_results_digest_id_workflow_digests_id_fk" FOREIGN KEY ("digest_id") REFERENCES "public"."workflow_digests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_test_steps" ADD CONSTRAINT "workflow_test_steps_test_id_workflow_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."workflow_tests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_test_steps" ADD CONSTRAINT "workflow_test_steps_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_tests" ADD CONSTRAINT "workflow_tests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_tests" ADD CONSTRAINT "workflow_tests_workspace_id_workflow_id_workflows_workspace_id_id_fk" FOREIGN KEY ("workspace_id","workflow_id") REFERENCES "public"."workflows"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_tests" ADD CONSTRAINT "workflow_tests_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_tests" ADD CONSTRAINT "workflow_tests_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_uses" ADD CONSTRAINT "workflow_uses_version_id_workflow_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."workflow_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_months" ADD CONSTRAINT "credit_months_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_choices" ADD CONSTRAINT "email_choices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_emails" ADD CONSTRAINT "notice_emails_notice_id_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_sign_ins" ADD CONSTRAINT "connection_sign_ins_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_sign_ins" ADD CONSTRAINT "connection_sign_ins_workspace_id_connection_id_connections_workspace_id_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."connections"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "do_not_contact" ADD CONSTRAINT "do_not_contact_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_checks" ADD CONSTRAINT "email_checks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_person_id_people_workspace_id_id_fk" FOREIGN KEY ("workspace_id","person_id") REFERENCES "public"."people"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_list_leads" ADD CONSTRAINT "live_list_leads_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_list_leads" ADD CONSTRAINT "live_list_leads_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_keys" ADD CONSTRAINT "person_keys_workspace_id_person_id_people_workspace_id_id_fk" FOREIGN KEY ("workspace_id","person_id") REFERENCES "public"."people"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_stats" ADD CONSTRAINT "sheet_stats_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people_searches" ADD CONSTRAINT "people_searches_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audience_additions_row_id_index" ON "audience_additions" USING btree ("row_id");--> statement-breakpoint
CREATE INDEX "audience_members_target_id_state_id_index" ON "audience_members" USING btree ("target_id","state","id");--> statement-breakpoint
CREATE INDEX "audience_members_identifiers" ON "audience_members" USING gin ("identifiers");--> statement-breakpoint
CREATE INDEX "audience_permissions_workspace_id_given_at_index" ON "audience_permissions" USING btree ("workspace_id","given_at");--> statement-breakpoint
CREATE INDEX "audience_permissions_audience_id_index" ON "audience_permissions" USING btree ("audience_id");--> statement-breakpoint
CREATE UNIQUE INDEX "audience_syncs_one_running" ON "audience_syncs" USING btree ("target_id") WHERE "audience_syncs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "audience_syncs_target_id_started_at_index" ON "audience_syncs" USING btree ("target_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "audience_targets_one" ON "audience_targets" USING btree ("audience_id","platform") WHERE "audience_targets"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "audience_targets_workspace_id_platform_index" ON "audience_targets" USING btree ("workspace_id","platform");--> statement-breakpoint
CREATE INDEX "audience_targets_open" ON "audience_targets" USING btree ("id") WHERE "audience_targets"."requested_revision" > "audience_targets"."synced_revision";--> statement-breakpoint
CREATE INDEX "audience_targets_waiting" ON "audience_targets" USING btree ("waiting_since") WHERE "audience_targets"."waiting_since" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "audiences_name" ON "audiences" USING btree ("workspace_id",lower("name")) WHERE "audiences"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "audiences_sheet_id_index" ON "audiences" USING btree ("sheet_id");--> statement-breakpoint
CREATE INDEX "audiences_due" ON "audiences" USING btree ("next_check_at") WHERE "audiences"."deleted_at" is null and "audiences"."paused_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_digests_one_open" ON "workflow_digests" USING btree ("version_id","step_id") WHERE "workflow_digests"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_enrollments_one_on_its_way" ON "workflow_enrollments" USING btree ("workflow_id","row_id") WHERE "workflow_enrollments"."status" in ('queued', 'active');--> statement-breakpoint
CREATE INDEX "workflow_enrollments_queued" ON "workflow_enrollments" USING btree ("workspace_id","id") WHERE "workflow_enrollments"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "workflow_enrollments_overdue" ON "workflow_enrollments" USING btree ("wake_at") WHERE "workflow_enrollments"."status" = 'active';--> statement-breakpoint
CREATE INDEX "workflow_enrollments_workflow_id_created_at_index" ON "workflow_enrollments" USING btree ("workflow_id","created_at");--> statement-breakpoint
CREATE INDEX "workflow_enrollments_workflow_id_status_index" ON "workflow_enrollments" USING btree ("workflow_id","status");--> statement-breakpoint
CREATE INDEX "workflow_enrollments_sheet_id_row_id_index" ON "workflow_enrollments" USING btree ("sheet_id","row_id");--> statement-breakpoint
CREATE INDEX "workflow_lookups_waiting" ON "workflow_lookups" USING btree ("sheet_id","output") WHERE "workflow_lookups"."run_id" is null;--> statement-breakpoint
CREATE INDEX "workflow_lookups_run_id_index" ON "workflow_lookups" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "workflow_runs_workflow_id_index" ON "workflow_runs" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "workflow_runs_test_id_index" ON "workflow_runs" USING btree ("test_id");--> statement-breakpoint
CREATE INDEX "workflow_step_results_workflow_id_entered_at_step_id_index" ON "workflow_step_results" USING btree ("workflow_id","entered_at","step_id");--> statement-breakpoint
CREATE INDEX "workflow_step_results_failed" ON "workflow_step_results" USING btree ("workflow_id","step_id") WHERE "workflow_step_results"."status" = 'failed';--> statement-breakpoint
CREATE INDEX "workflow_step_results_digest_id_index" ON "workflow_step_results" USING btree ("digest_id");--> statement-breakpoint
CREATE INDEX "workflow_tests_sheet_id_row_id_index" ON "workflow_tests" USING btree ("sheet_id","row_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_tests_one_running" ON "workflow_tests" USING btree ("workspace_id","user_id") WHERE "workflow_tests"."status" = 'running';--> statement-breakpoint
CREATE INDEX "workflow_uses_resource_resource_id_index" ON "workflow_uses" USING btree ("resource","resource_id");--> statement-breakpoint
CREATE INDEX "workflows_workspace_id_created_at_index" ON "workflows" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "workflows_listening" ON "workflows" USING btree ("workspace_id","start_kind") WHERE "workflows"."enabled_since" is not null and "workflows"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "workflows_due" ON "workflows" USING btree ("next_start_at") WHERE "workflows"."next_start_at" is not null;--> statement-breakpoint
CREATE INDEX "billing_accounts_synced_at_index" ON "billing_accounts" USING btree ("synced_at");--> statement-breakpoint
CREATE INDEX "notices_open" ON "notices" USING btree ("created_at") WHERE "notices"."finished_at" is null;--> statement-breakpoint
CREATE INDEX "payments_workspace_id_paid_at_index" ON "payments" USING btree ("workspace_id","paid_at");--> statement-breakpoint
CREATE INDEX "payments_workspace_id_month_index" ON "payments" USING btree ("workspace_id","month");--> statement-breakpoint
CREATE INDEX "stripe_events_open" ON "stripe_events" USING btree ("received_at") WHERE "stripe_events"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "connection_sign_ins_expires_at_index" ON "connection_sign_ins" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "connections_one_live" ON "connections" USING btree ("workspace_id","platform") WHERE "connections"."status" in ('connected', 'signed_out');--> statement-breakpoint
CREATE INDEX "connections_platform_external_user_id_index" ON "connections" USING btree ("platform","external_user_id");--> statement-breakpoint
CREATE INDEX "connections_expiring" ON "connections" USING btree ("access_token_expires_at") WHERE "connections"."status" = 'connected';--> statement-breakpoint
CREATE INDEX "events_occurred_at_index" ON "events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "events_open" ON "events" USING btree ("id") WHERE "events"."delivered_at" is null and "events"."failed_at" is null;--> statement-breakpoint
CREATE INDEX "do_not_contact_workspace_id_entry_id_index" ON "do_not_contact" USING btree ("workspace_id","entry_id");--> statement-breakpoint
CREATE INDEX "leads_workspace_id_person_id_index" ON "leads" USING btree ("workspace_id","person_id");--> statement-breakpoint
CREATE INDEX "leads_sheet_id_index" ON "leads" USING btree ("sheet_id");--> statement-breakpoint
CREATE INDEX "leads_person_id_index" ON "leads" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "live_list_leads_person_id_index" ON "live_list_leads" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "person_keys_person_id_index" ON "person_keys" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "list_builds_one_running" ON "list_builds" USING btree ("sheet_id") WHERE "list_builds"."status" = 'running';--> statement-breakpoint
CREATE INDEX "list_builds_running" ON "list_builds" USING btree ("status") WHERE "list_builds"."status" = 'running';--> statement-breakpoint
CREATE INDEX "list_builds_sheet_id_index" ON "list_builds" USING btree ("sheet_id");--> statement-breakpoint
CREATE INDEX "people_searches_workspace_id_query_hash_created_at_index" ON "people_searches" USING btree ("workspace_id","query_hash","created_at");--> statement-breakpoint
CREATE INDEX "lookups_owner_row_id_index" ON "lookups" USING btree ("owner_row_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sheet_columns_one_per_field" ON "sheet_columns" USING btree ("sheet_id","field") WHERE "sheet_columns"."field" is not null and "sheet_columns"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "sheet_rows_one_per_lead" ON "sheet_rows" USING btree ("sheet_id","lead_id") WHERE "sheet_rows"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "workspaces_deleted" ON "workspaces" USING btree ("deleted_at") WHERE "workspaces"."deleted_at" is not null;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_requestId_unique" UNIQUE("request_id");--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_live" CHECK (not "sheets"."is_live" or ("sheets"."source" = 'leads' and "sheets"."rules" is not null));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_run_limit" CHECK ("workspaces"."default_run_limit_micros" between 1000 and 1000000000);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_lead_limit" CHECK ("workspaces"."default_lead_limit_micros" between 1000 and 10000000);