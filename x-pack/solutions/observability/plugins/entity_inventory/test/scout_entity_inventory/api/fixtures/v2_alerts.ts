/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { randomUUID } from 'crypto';
import type { EsClient } from '@kbn/scout-oblt';

/** The alerting v2 events data stream, which a rule's runs append to. */
const RULE_EVENTS_INDEX = '.rule-events';

/** The alerting v2 actions data stream, which the dispatcher writes its decisions to. */
const ALERT_ACTIONS_INDEX = '.alert-actions';

const DEFAULT_SPACE_ID = 'default';

const MINUTE_MS = 60 * 1000;

export interface PlannedV2Alert {
  alertId: string;
  ruleId: string;
  spaceId: string;
  /** The values the rule grouped by, as they are stored in the `data` of an event. */
  group: Record<string, string>;
  /** Whether a later event recovers the alert. */
  recovered: boolean;
  /**
   * Whether a later event keeps the alert active with no group values, which is what the events of a
   * rule run after the first one look like.
   */
  continuedWithoutData?: boolean;
  /** Whether a later event keeps the alert active with its group values. */
  continued?: boolean;
  /**
   * Whether a newest active event is written just before the request, too young for the count to
   * judge whether it is in a maintenance window. Without `firstEventUnjudged`, it follows an older
   * active event.
   */
  unjudgedEvent?: boolean;
  /** Whether the alert has no event old enough to be judged, only the `unjudgedEvent`. */
  firstEventUnjudged?: boolean;
  /** The events of the alert the dispatcher suppressed for a maintenance window. */
  suppressed?: PlannedV2Event[];
}

/** One event of a planned alert: its first, its later (recovery or continuation) or its unjudged one. */
export type PlannedV2Event = 'first' | 'later' | 'unjudged';

/**
 * A maintenance window suppression for the series of a planned alert that does not belong to it,
 * because its rule or its space differs. It must not count for the alert.
 */
export interface StraySuppression {
  /** The planned alert whose first event the suppression names, by its group hash. */
  alertId: string;
  ruleId: string;
  spaceId: string;
}

/** A rule to create, with the fields it groups by; none for a rule that does not group. */
export interface PlannedV2Rule {
  id: string;
  groupingFields: string[];
}

/** The v2 alerts one run will write, planned before any write so cleanup always has their ids. */
export interface PlannedV2Alerts {
  /** A rule that stays in place, so the alerts it raised are counted. */
  keptRuleId: string;
  /** A rule the test deletes after its alerts were written, so those alerts are not counted. */
  removedRuleId: string;
  rules: PlannedV2Rule[];
  ruleIds: string[];
  alerts: PlannedV2Alert[];
  /** Suppressions of the first event of a planned alert, in another rule or space. */
  straySuppressions: StraySuppression[];
}

const CART_API_GROUP = {
  'kubernetes.namespace': 'checkout',
  'kubernetes.deployment.name': 'cart-api',
};

const IDENTITY_FIELDS = Object.keys(CART_API_GROUP);

/**
 * Plans the alerts of the archive's `checkout/cart-api` deployment. In the test space the kept rule
 * has seven active alerts:
 * - `active-1`, and `active-2` with a later event without group values, in no maintenance window;
 * - `maintained`, whose only event was suppressed for a maintenance window;
 * - `maintenance-ended`, whose first event was suppressed and whose later event was not;
 * - `suppressed-unjudged`, whose event that is too young to judge was suppressed and whose older
 *   event was not;
 * - `maintained-unjudged-newer`, whose first event was suppressed and whose newer event is too young
 *   to judge and has no decision yet;
 * - `only-unjudged`, whose only event is too young to judge, though it was suppressed.
 * Two of them, `maintained` and `maintained-unjudged-newer`, are in a maintenance window.
 *
 * The kept rule also has a recovered alert, whose recovery event was suppressed, and one that groups
 * by the deployment name only, so its identity is incomplete. The removed rule has one active alert.
 * Two more rules carry the entity's values in the rows of their events without grouping by them: one
 * does not group at all and one groups by an unrelated field. Their alerts are not counted, because
 * only a field a rule grouped by identifies the alert. The default space gets one active alert of the
 * kept rule's id as a control: a query that ignored the request's space would count it. Suppressions
 * of `active-1`'s first event in the removed rule and in the default space must not put it in a
 * maintenance window.
 */
export const planV2Alerts = (testSpaceId: string): PlannedV2Alerts => {
  const runId = `entity-inventory-scout-v2-${randomUUID()}`;
  const keptRuleId = `${runId}-kept-rule`;
  const removedRuleId = `${runId}-removed-rule`;
  const ungroupedRuleId = `${runId}-ungrouped-rule`;
  const foreignGroupRuleId = `${runId}-foreign-group-rule`;
  const rules: PlannedV2Rule[] = [
    { id: keptRuleId, groupingFields: IDENTITY_FIELDS },
    { id: removedRuleId, groupingFields: IDENTITY_FIELDS },
    { id: ungroupedRuleId, groupingFields: [] },
    { id: foreignGroupRuleId, groupingFields: ['service.name'] },
  ];
  const alert = (
    name: string,
    overrides: Partial<Omit<PlannedV2Alert, 'alertId'>> = {}
  ): PlannedV2Alert => ({
    alertId: `${runId}-${name}`,
    ruleId: keptRuleId,
    spaceId: testSpaceId,
    group: CART_API_GROUP,
    recovered: false,
    ...overrides,
  });
  return {
    keptRuleId,
    removedRuleId,
    rules,
    ruleIds: rules.map(({ id }) => id),
    alerts: [
      alert('active-1'),
      alert('active-2', { continuedWithoutData: true }),
      alert('maintained', { suppressed: ['first'] }),
      alert('maintenance-ended', { continued: true, suppressed: ['first'] }),
      alert('suppressed-unjudged', { unjudgedEvent: true, suppressed: ['unjudged'] }),
      alert('maintained-unjudged-newer', { unjudgedEvent: true, suppressed: ['first'] }),
      alert('only-unjudged', {
        unjudgedEvent: true,
        firstEventUnjudged: true,
        suppressed: ['unjudged'],
      }),
      alert('recovered', { recovered: true, suppressed: ['later'] }),
      alert('name-only', { group: { 'kubernetes.deployment.name': 'cart-api' } }),
      alert('removed-rule', { ruleId: removedRuleId }),
      alert('ungrouped-rule', { ruleId: ungroupedRuleId }),
      alert('foreign-group-rule', { ruleId: foreignGroupRuleId }),
      alert('default-space', { spaceId: DEFAULT_SPACE_ID }),
    ],
    straySuppressions: [
      { alertId: `${runId}-active-1`, ruleId: removedRuleId, spaceId: testSpaceId },
      { alertId: `${runId}-active-1`, ruleId: keptRuleId, spaceId: DEFAULT_SPACE_ID },
    ],
  };
};

const buildEvent = (
  { alertId, ruleId, spaceId, group }: PlannedV2Alert,
  status: 'active' | 'inactive',
  at: Date
) => ({
  '@timestamp': at.toISOString(),
  type: 'alert',
  space_id: spaceId,
  rule: { id: ruleId, version: 1 },
  group_hash: alertId,
  status: status === 'active' ? 'breached' : 'recovered',
  alert: { id: alertId, status },
  // A recovery event carries no group values, as in a real rule run.
  data: status === 'active' ? group : {},
});

/**
 * A dispatcher decision that suppressed an event for a maintenance window, in the shape the
 * dispatcher writes it: keyed by rule id and group hash, with the event's timestamp and no alert id.
 */
const buildSuppression = (
  { ruleId, spaceId, groupHash }: { ruleId: string; spaceId: string; groupHash: string },
  eventAt: Date,
  decidedAt: Date
) => ({
  '@timestamp': decidedAt.toISOString(),
  last_series_event_timestamp: eventAt.toISOString(),
  actor: { type: 'internal' },
  action_type: 'suppress',
  action_subtype: 'maintenance_window',
  maintenance_window_id: 'entity-inventory-scout-window',
  reason: 'maintenance_window:entity-inventory-scout-window',
  rule_id: ruleId,
  group_hash: groupHash,
  space_id: spaceId,
});

/**
 * Writes the planned alerts as events and the dispatcher's maintenance window suppressions as
 * actions. Each alert gets an active event 10 minutes ago, unless its first event is unjudged; a
 * later event 5 minutes ago recovers or continues it; an unjudged event is written now, so the
 * request must follow within the judgment delay of a minute. They are written just before the
 * request, because the count only reads the last day.
 */
export const seedV2Alerts = async (
  esClient: EsClient,
  { alerts, straySuppressions }: PlannedV2Alerts
): Promise<void> => {
  const now = Date.now();
  const eventTimes: Record<PlannedV2Event, Date> = {
    first: new Date(now - 10 * MINUTE_MS),
    later: new Date(now - 5 * MINUTE_MS),
    unjudged: new Date(now),
  };
  const decidedAt = new Date(now);
  // `create` rather than `index`: both are data streams, which only accept `create`.
  const createEvent = { create: { _index: RULE_EVENTS_INDEX } };
  const createAction = { create: { _index: ALERT_ACTIONS_INDEX } };
  const eventOperations = alerts.flatMap((alert) => [
    ...(alert.firstEventUnjudged
      ? []
      : [createEvent, buildEvent(alert, 'active', eventTimes.first)]),
    ...(alert.recovered ? [createEvent, buildEvent(alert, 'inactive', eventTimes.later)] : []),
    ...(alert.continuedWithoutData
      ? [createEvent, { ...buildEvent(alert, 'active', eventTimes.later), data: {} }]
      : []),
    ...(alert.continued ? [createEvent, buildEvent(alert, 'active', eventTimes.later)] : []),
    ...(alert.unjudgedEvent ? [createEvent, buildEvent(alert, 'active', eventTimes.unjudged)] : []),
  ]);
  const actionOperations = alerts.flatMap(({ alertId, ruleId, spaceId, suppressed = [] }) =>
    suppressed.flatMap((event) => [
      createAction,
      buildSuppression({ ruleId, spaceId, groupHash: alertId }, eventTimes[event], decidedAt),
    ])
  );
  const strayOperations = straySuppressions.flatMap(({ alertId, ruleId, spaceId }) => [
    createAction,
    buildSuppression({ ruleId, spaceId, groupHash: alertId }, eventTimes.first, decidedAt),
  ]);
  const operations = [...eventOperations, ...actionOperations, ...strayOperations];
  const { errors, items } = await esClient.bulk({ operations, refresh: 'wait_for' });
  if (errors) {
    const failures = items.flatMap(({ create }) =>
      create?.error ? [create.error.reason ?? 'unknown error'] : []
    );
    throw new Error(`Failed to seed the alerting v2 events and actions: ${failures.join('; ')}`);
  }
};

/**
 * Removes the events and actions a run planned, by their rule ids, whether or not they were all
 * written.
 */
export const cleanV2Alerts = async (
  esClient: EsClient,
  { ruleIds }: PlannedV2Alerts
): Promise<void> => {
  await esClient.deleteByQuery({
    index: RULE_EVENTS_INDEX,
    query: { terms: { 'rule.id': ruleIds } },
    conflicts: 'proceed',
    refresh: true,
    ignore_unavailable: true,
  });
  await esClient.deleteByQuery({
    index: ALERT_ACTIONS_INDEX,
    query: { terms: { rule_id: ruleIds } },
    conflicts: 'proceed',
    refresh: true,
    ignore_unavailable: true,
  });
};

/**
 * The body of a disabled rule, so it is stored but never runs and writes no events of its own. The
 * rule groups by the given fields, or not at all when there are none.
 */
export const buildDisabledRule = ({ id, groupingFields }: PlannedV2Rule) => ({
  id,
  enabled: false,
  kind: 'alert' as const,
  metadata: { name: `Entity inventory Scout rule ${id}` },
  time_field: '@timestamp',
  schedule: { every: '1m', lookback: '5m' },
  query: {
    base: 'FROM metrics-kubernetes.state_deployment-* | STATS n = COUNT(*) BY kubernetes.namespace, kubernetes.deployment.name',
    breach: { segment: 'WHERE n > 0' },
  },
  recovery: { strategy: 'no_breach' as const },
  no_data: { strategy: 'keep_last' as const },
  ...(groupingFields.length > 0 ? { grouping: { fields: groupingFields } } : {}),
  state_transition: { pending: { count: 0 }, recovering: { count: 0 } },
});
