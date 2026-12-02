/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider } from '@fluentui/react-components';
import '@vitejs/plugin-react/preamble';
import React from 'react';
/* eslint-disable import/no-internal-modules -- This dev-only bootstrap imports the exact implementation and styles under evaluation. */
import 'react-data-grid/lib/styles.css';
import { createRoot } from 'react-dom/client';
import { MetricCard } from '../../../packages/vscode-ext-webview-fluentui/src/components/MetricGrid/MetricCard.tsx';
import { createVSCodeFluentTheme } from '../../../packages/vscode-ext-webview-fluentui/src/theme/core/createVSCodeFluentTheme.ts';
import { TypedValueCell } from '../../../src/webviews/documentdb/collectionView/components/resultsTab/TypedValueCell.tsx';
import '../../../src/webviews/documentdb/collectionView/components/resultsTab/dataGridTheme.scss';

export { createRoot, createVSCodeFluentTheme, FluentProvider, MetricCard, React, TypedValueCell };
