import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { stores } from './core.js';
import { conversations } from './commerce.js';

export const agentRuns = pgTable(
  'agent_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    model: text('model').notNull(),
    personalityMode: text('personality_mode').notNull().default('charming'),
    status: text('status').notNull().default('running'), // 'running' | 'completed' | 'failed'
    latencyMs: integer('latency_ms'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [index('agent_runs_store_created_idx').on(table.storeId, table.createdAt)],
);

export const toolExecutionLogs = pgTable(
  'tool_execution_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    agentRunId: uuid('agent_run_id').references(() => agentRuns.id, { onDelete: 'cascade' }),
    mcpServer: text('mcp_server').notNull(), // 'inventory' | 'billing' | 'memory' | 'supplier'
    toolName: text('tool_name').notNull(),
    inputJson: jsonb('input_json'),
    outputJson: jsonb('output_json'),
    ok: boolean('ok').notNull().default(true),
    durationMs: integer('duration_ms').notNull().default(0),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('tool_execution_logs_store_created_idx').on(table.storeId, table.createdAt),
    index('tool_execution_logs_run_idx').on(table.agentRunId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    actorType: text('actor_type').notNull(), // 'owner' | 'staff' | 'mithu_agent' | 'mcp_tool' | 'system'
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    metadataJson: jsonb('metadata_json'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audit_logs_store_created_idx').on(table.storeId, table.createdAt)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    operation: text('operation').notNull(),
    requestHash: text('request_hash').notNull(),
    responseJson: jsonb('response_json'),
    status: text('status').notNull().default('in_progress'), // 'in_progress' | 'completed' | 'failed'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('idempotency_keys_store_key_op_uidx').on(table.storeId, table.key, table.operation),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'published' | 'failed'
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('outbox_events_status_created_idx').on(table.status, table.createdAt)],
);
