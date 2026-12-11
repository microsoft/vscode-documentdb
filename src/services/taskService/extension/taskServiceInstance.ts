/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    createTaskService,
    DEFAULT_MAX_FINISHED_TASKS,
    type TaskService as TaskServiceType,
} from '@microsoft/vscode-ext-tasks';
import { createTaskProgressReportingService } from '@microsoft/vscode-ext-tasks/vscode';
import { ext } from '../../../extensionVariables';
import { getExtensionTaskProgressStrings } from './extensionPresentationStrings';
import { admitExtensionResources, getExtensionTaskStrings } from './extensionTaskOptions';

export const TaskService: TaskServiceType = createTaskService({
    strings: getExtensionTaskStrings(),
    maxFinishedTasks: DEFAULT_MAX_FINISHED_TASKS,
    admitResources: admitExtensionResources,
});
export const TaskProgressReportingService = createTaskProgressReportingService({
    strings: getExtensionTaskProgressStrings(),
    showOutput: () => ext.outputChannel.show(),
});
