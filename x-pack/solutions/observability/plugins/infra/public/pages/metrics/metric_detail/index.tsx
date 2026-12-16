/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import React from 'react';
import { useRouteMatch } from 'react-router-dom';
import { i18n } from '@kbn/i18n';
import { ItemTypeRT } from '@kbn/metrics-data-access-plugin/common';
import { NotFoundPage } from '../../404';
import { AssetDetailPage } from './asset_detail_page';
import { MetricDetailPage } from './metric_detail_page';
import { PodMetricDetailSchema } from './components/pod_metric_detail_schema';
import { MetricsTimeProvider } from './hooks/use_metrics_time';

export const NodeDetail = () => {
  const {
    params: { type: nodeType, node: nodeId },
  } = useRouteMatch<{ type: string; node: string }>();

  // The type comes straight from the URL, so an unknown value must not reach the inventory model lookup.
  if (!ItemTypeRT.is(nodeType)) {
    return (
      <NotFoundPage
        title={i18n.translate('xpack.infra.header.infrastructureLabel', {
          defaultMessage: 'Infrastructure',
        })}
      />
    );
  }

  if (nodeType === 'host' || nodeType === 'container') {
    return <AssetDetailPage />;
  }

  if (nodeType === 'pod') {
    return (
      <MetricsTimeProvider>
        <PodMetricDetailSchema nodeId={nodeId} />
      </MetricsTimeProvider>
    );
  }

  return (
    <MetricsTimeProvider>
      <MetricDetailPage />
    </MetricsTimeProvider>
  );
};
