/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { NodeDetail } from '.';

const mockRouteParams = { type: 'host', node: 'node-1' };

jest.mock('react-router-dom', () => ({
  useRouteMatch: () => ({ params: mockRouteParams }),
}));

jest.mock('../../404', () => ({
  NotFoundPage: ({ title }: { title: string }) => (
    <div data-test-subj="infraNotFoundPage">{title}</div>
  ),
}));

jest.mock('./asset_detail_page', () => ({
  AssetDetailPage: () => <div data-test-subj="assetDetailPage" />,
}));

jest.mock('./metric_detail_page', () => ({
  MetricDetailPage: () => <div data-test-subj="metricDetailPage" />,
}));

jest.mock('./components/pod_metric_detail_schema', () => ({
  PodMetricDetailSchema: () => <div data-test-subj="podMetricDetailSchema" />,
}));

jest.mock('./hooks/use_metrics_time', () => ({
  MetricsTimeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('NodeDetail', () => {
  it.each([
    ['host', 'assetDetailPage'],
    ['container', 'assetDetailPage'],
    ['pod', 'podMetricDetailSchema'],
    ['awsEC2', 'metricDetailPage'],
    ['awsS3', 'metricDetailPage'],
    ['awsRDS', 'metricDetailPage'],
    ['awsSQS', 'metricDetailPage'],
  ])('renders the detail page for the "%s" type', (type, testSubj) => {
    mockRouteParams.type = type;

    render(<NodeDetail />);

    expect(screen.getByTestId(testSubj)).toBeInTheDocument();
    expect(screen.queryByTestId('infraNotFoundPage')).not.toBeInTheDocument();
  });

  it.each(['hosts', 'unknown', ''])(
    'renders the not-found page instead of throwing for the unknown "%s" type',
    (type) => {
      mockRouteParams.type = type;

      render(<NodeDetail />);

      expect(screen.getByTestId('infraNotFoundPage')).toHaveTextContent('Infrastructure');
      expect(screen.queryByTestId('metricDetailPage')).not.toBeInTheDocument();
    }
  );
});
