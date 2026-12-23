/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    AzureWizard,
    callWithTelemetryAndErrorHandling,
    createContextValue,
    UserCancelledError,
    type IActionContext,
} from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import * as vscode from 'vscode';
import { nonNullProp } from '../../utils/nonNull';

import { authMethodFromString, AuthMethodId, authMethodsFromString } from '../../documentdb/auth/AuthMethod';
import { evaluateEntraDestinationFromSettings } from '../../documentdb/auth/entraDestinationSettings';
import { showConnectionFailedAndMaybeOfferDecodedRetry } from '../../documentdb/auth/urlEncodedPassword';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { CredentialCache } from '../../documentdb/CredentialCache';
import { showClusterConnectFailure } from '../../documentdb/showClusterConnectFailure';
import { DocumentDBConnectionString } from '../../documentdb/utils/DocumentDBConnectionString';
import { Views } from '../../documentdb/Views';
import { type AuthenticateWizardContext } from '../../documentdb/wizards/authenticate/AuthenticateWizardContext';
import { ChooseAuthMethodStep } from '../../documentdb/wizards/authenticate/ChooseAuthMethodStep';
import { ProvidePasswordStep } from '../../documentdb/wizards/authenticate/ProvidePasswordStep';
import { ProvideUserNameStep } from '../../documentdb/wizards/authenticate/ProvideUsernameStep';
import { SaveCredentialsStep } from '../../documentdb/wizards/authenticate/SaveCredentialsStep';
import { SelectEntraTokenSourceStep } from '../../documentdb/wizards/authenticate/SelectEntraTokenSourceStep';
import { ext } from '../../extensionVariables';
import { ConnectionReachabilityService } from '../../services/connectionReachabilityService';
import { ConnectionStorageService, ConnectionType, isConnection } from '../../services/connectionStorageService';
import { ClusterItemBase, type EphemeralClusterCredentials } from '../documentdb/ClusterItemBase';
import { type DiagnosticCredentialRead } from '../documentdb/diagnosticCredentialRead';
import { type TreeCluster } from '../models/BaseClusterModel';
import { type TreeElementWithStorageId } from '../TreeElementWithStorageId';
import { getCliSharingPresentation, getCliSharingTags } from './cliSharingPresentation';
import { buildClusterTreeItem } from './clusterItemPresentation';
import { resolveStorageZone, type ConnectionClusterModel } from './models/ConnectionClusterModel';
import { buildSavedConnectionSecrets } from './savedConnectionSecrets';

interface GetCredentialsOptions {
    readonly ensureReachable?: boolean;
}

export class DocumentDBClusterItem extends ClusterItemBase<ConnectionClusterModel> implements TreeElementWithStorageId {
    public override readonly cluster: TreeCluster<ConnectionClusterModel>;

    constructor(mongoCluster: TreeCluster<ConnectionClusterModel>) {
        super(mongoCluster);
        this.cluster = mongoCluster; // Explicit initialization
    }

    public get storageId(): string {
        return this.cluster.storageId;
    }

    public override async getUnauthenticatedEndpoint(): Promise<string | undefined> {
        const connection = await ConnectionStorageService.get(this.storageId, resolveStorageZone(this.cluster));
        return connection && isConnection(connection) ? connection.secrets.connectionString : undefined;
    }

    public async getCredentials(options?: GetCredentialsOptions): Promise<EphemeralClusterCredentials | undefined> {
        const connectionType = resolveStorageZone(this.cluster);
        const connectionCredentials = await ConnectionStorageService.get(this.storageId, connectionType);

        if (!connectionCredentials || !isConnection(connectionCredentials)) {
            return undefined;
        }

        if (options?.ensureReachable !== false) {
            await this.ensureConnectionReachable(connectionCredentials.properties, this.cluster.clusterId);
        }

        return {
            connectionString: connectionCredentials.secrets.connectionString,
            availableAuthMethods: authMethodsFromString(connectionCredentials.properties.availableAuthMethods),
            selectedAuthMethod: authMethodFromString(connectionCredentials.properties.selectedAuthMethod),
            connectionProperties: connectionCredentials.properties,

            // Structured auth configurations
            nativeAuthConfig: connectionCredentials.secrets.nativeAuthConfig,
            entraIdAuthConfig: connectionCredentials.secrets.entraIdAuthConfig
                ? {
                      tenantId: connectionCredentials.secrets.entraIdAuthConfig.tenantId,
                  }
                : undefined,
            managedIdentityAuthConfig: connectionCredentials.secrets.managedIdentityAuthConfig,
        };
    }

    /** Stored data only: the diagnostics `prepare` check owns endpoint preparation (design §4.3). */
    public override getCredentialsForDiagnostics(
        _read: DiagnosticCredentialRead,
    ): Promise<EphemeralClusterCredentials | undefined> {
        return this.getCredentials({ ensureReachable: false });
    }

    /**
     * Authenticates and connects to the MongoDB cluster.
     * @param context The action context.
     * @returns An instance of ClustersClient if successful; otherwise, null.
     */
    protected async authenticateAndConnect(): Promise<ClustersClient | null> {
        const result = await callWithTelemetryAndErrorHandling('connect', async (context: IActionContext) => {
            context.telemetry.properties.view = Views.ConnectionsView;
            context.telemetry.properties.connectionInitiatedFrom = Views.ConnectionsView;

            ext.outputChannel.appendLine(
                l10n.t('Attempting to authenticate with "{cluster}"…', {
                    cluster: this.cluster.name,
                }),
            );

            const connectionType = resolveStorageZone(this.cluster);

            context.telemetry.properties.connectionType = connectionType;

            const connectionCredentials = await ConnectionStorageService.get(this.storageId, connectionType);

            if (!connectionCredentials || !isConnection(connectionCredentials)) {
                return null;
            }

            await this.ensureConnectionReachable(connectionCredentials.properties, this.cluster.clusterId);

            const connectionString = new DocumentDBConnectionString(connectionCredentials.secrets.connectionString);

            // Use nativeAuthConfig for credentials
            let username: string | undefined = connectionCredentials.secrets.nativeAuthConfig?.connectionUser;
            let password: string | undefined = connectionCredentials.secrets.nativeAuthConfig?.connectionPassword;
            let authMethod: AuthMethodId | undefined = authMethodFromString(
                connectionCredentials.properties.selectedAuthMethod,
            );
            let managedIdentityAuthConfig = connectionCredentials.secrets.managedIdentityAuthConfig;

            /**
             * Prompt for credentials if no auth method selected or
             * native auth but no username/password set.
             *
             * NoAuth connections are intentionally anonymous: they have a defined auth
             * method and need no credentials, so they must skip the authenticate wizard.
             */
            const needsNativeCredentials =
                authMethod === AuthMethodId.NativeAuth &&
                (!username || username.length === 0 || !password || password.length === 0);

            if (!authMethod || needsNativeCredentials) {
                const wizardContext: AuthenticateWizardContext = {
                    ...context,
                    connectionString: connectionCredentials.secrets.connectionString,
                    entraDestinationAllowed: evaluateEntraDestinationFromSettings(
                        connectionCredentials.secrets.connectionString,
                    ).allowed,
                    availableAuthMethods: authMethodsFromString(connectionCredentials.properties.availableAuthMethods),
                    selectedAuthMethod: authMethod,

                    // provide the default value for the username
                    adminUserName: username,
                    password: password,
                    resourceName: this.cluster.name,

                    managedIdentityAuthConfig: managedIdentityAuthConfig,

                    // enforce the user to confirm theusername
                    selectedUserName: undefined,
                };

                // Prompt the user for credentials using the extracted method
                const credentialsProvided = await this.promptForCredentials(wizardContext);

                // If the wizard was aborted or failed, return null
                if (!credentialsProvided) {
                    this.lastConnectionOutcome = 'canceled';
                    context.telemetry.properties.result = 'Canceled';
                    context.telemetry.properties.connectionResult = 'cancelled';
                    return null;
                }

                if (wizardContext.password) {
                    context.valuesToMask.push(wizardContext.password);
                }

                username = wizardContext.selectedUserName;
                password = wizardContext.password;
                authMethod = nonNullProp(
                    wizardContext,
                    'selectedAuthMethod',
                    'wizardContext.selectedAuthMethod',
                    'DocumentDBClusterItem.ts',
                );
                // An empty config is meaningful: it selects the system-assigned identity.
                managedIdentityAuthConfig =
                    authMethod === AuthMethodId.ManagedIdentity
                        ? (wizardContext.managedIdentityAuthConfig ?? {})
                        : undefined;

                if (wizardContext.saveCredentials) {
                    ext.outputChannel.append(
                        l10n.t('Saving credentials for "{clusterName}"…', {
                            clusterName: this.cluster.name,
                        }),
                    );

                    const connectionType = resolveStorageZone(this.cluster);

                    const connection = await ConnectionStorageService.get(this.storageId, connectionType);
                    if (connection && isConnection(connection)) {
                        connection.properties.selectedAuthMethod = authMethod;
                        connection.secrets = buildSavedConnectionSecrets({
                            connectionString: connectionString.toString(),
                            authMethod,
                            username,
                            password,
                            entraIdAuthConfig: connectionCredentials.secrets.entraIdAuthConfig,
                            managedIdentityAuthConfig,
                        });
                        try {
                            await ConnectionStorageService.save(connectionType, connection, true);
                        } catch (pushError) {
                            console.error(`Failed to save credentials for connection "${this.id}":`, pushError);
                            void vscode.window.showErrorMessage(
                                l10n.t('Failed to save credentials for "{cluster}".', {
                                    cluster: this.cluster.name,
                                }),
                            );
                        }
                    } else {
                        console.error(`Connection with ID "${this.storageId}" not found in storage.`);
                        void vscode.window.showErrorMessage(
                            l10n.t('Failed to save credentials for "{cluster}".', {
                                cluster: this.cluster.name,
                            }),
                        );
                    }
                }
            }

            switch (authMethod) {
                case AuthMethodId.MicrosoftEntraID:
                    ext.outputChannel.append(l10n.t('Connecting to the cluster using a Microsoft Entra account…'));
                    break;
                case AuthMethodId.ManagedIdentity:
                    ext.outputChannel.append(l10n.t('Connecting to the cluster using a managed identity…'));
                    break;
                default:
                    ext.outputChannel.append(
                        l10n.t('Connecting to the cluster as "{username}"…', {
                            username: username ?? '',
                        }),
                    );
            }

            // Cache the credentials using clusterId for stable caching across folder moves
            CredentialCache.setAuthCredentials(
                this.cluster.clusterId,
                authMethod,
                connectionString.toString(),
                username && password
                    ? {
                          connectionUser: username,
                          connectionPassword: password,
                      }
                    : undefined,
                this.cluster.emulatorConfiguration, // workspace items can potentially be connecting to an emulator, so we always pass it
                connectionCredentials.secrets.entraIdAuthConfig,
                managedIdentityAuthConfig,
            );

            let clustersClient: ClustersClient;
            const clusterId = this.cluster.clusterId;
            let epoch = ClustersClient.getEpoch(clusterId);

            // Attempt to create the client with the provided credentials
            try {
                clustersClient = await this.getClientWithProgress(this.cluster.clusterId);
            } catch (error) {
                if (error instanceof UserCancelledError) {
                    context.telemetry.properties.connectionResult = 'cancelled';
                    throw error;
                }
                this.reportConnectionAttempt(context, 'failed');
                ext.outputChannel.appendLine(
                    l10n.t('Error: {error}', { error: error instanceof Error ? error.message : String(error) }),
                );

                // If the password looks URL-encoded (e.g. copy-pasted from a connection URL),
                // offer a single, user-confirmed retry with the decoded value. We never
                // silently decode-and-retry to avoid tripping server-side lockout policies.
                const { decodedPassword } = await showConnectionFailedAndMaybeOfferDecodedRetry({
                    clusterId: this.cluster.clusterId,
                    clusterName: this.cluster.name,
                    password,
                    isNativeAuth: authMethod === AuthMethodId.NativeAuth,
                    originalError: error,
                    context,
                });

                if (ClustersClient.getEpoch(clusterId) !== epoch) {
                    return null;
                }
                let failure: unknown = error;
                if (decodedPassword) {
                    context.valuesToMask.push(decodedPassword);

                    CredentialCache.setAuthCredentials(
                        this.cluster.clusterId,
                        authMethod,
                        connectionString.toString(),
                        { connectionUser: username ?? '', connectionPassword: decodedPassword },
                        this.cluster.emulatorConfiguration,
                        connectionCredentials.secrets.entraIdAuthConfig,
                    );

                    const closing = ClustersClient.deleteClient(clusterId);
                    epoch = ClustersClient.getEpoch(clusterId);
                    await closing;
                    if (ClustersClient.getEpoch(clusterId) !== epoch) {
                        return null;
                    }

                    // Narrow try/catch to the connection attempt only so that errors
                    // from credential persistence don't discard a successful connection.
                    let retryClient: ClustersClient | undefined;
                    try {
                        retryClient = await this.getClientWithProgress(this.cluster.clusterId);
                    } catch (retryErr: unknown) {
                        failure = retryErr;
                        if (retryErr instanceof UserCancelledError) {
                            context.telemetry.properties.connectionResult = 'cancelled';
                            context.telemetry.properties.urlDecodePasswordResult = 'cancelled';
                            throw retryErr;
                        }

                        const retryError = retryErr instanceof Error ? retryErr : new Error(String(retryErr));
                        ext.outputChannel.appendLine(l10n.t('Retry Error: {error}', { error: retryError.message }));
                        context.telemetry.properties.urlDecodePasswordResult = 'failed';
                        this.reportConnectionAttempt(context, 'failed');

                        await showClusterConnectFailure({
                            clusterId: this.cluster.clusterId,
                            clusterName: this.cluster.name,
                            error: retryErr,
                            context,
                        });
                    }

                    if (retryClient) {
                        ext.outputChannel.appendLine(
                            l10n.t('Connected to the cluster "{cluster}" using decoded password.', {
                                cluster: this.cluster.name,
                            }),
                        );
                        context.telemetry.properties.urlDecodePasswordResult = 'succeeded';
                        this.reportConnectionAttempt(context, 'success', retryClient);

                        // Offer to persist the corrected password so the user does not have to retry next time.
                        const updateButton = l10n.t('Update saved password');
                        const saveChoice = await vscode.window.showInformationMessage(
                            l10n.t(
                                'Connected to "{cluster}" using the decoded password. Would you like to update your saved credentials with the correctly formatted password?',
                                { cluster: this.cluster.name },
                            ),
                            { modal: false },
                            updateButton,
                        );

                        if (saveChoice === updateButton && ClustersClient.getEpoch(clusterId) === epoch) {
                            try {
                                connectionCredentials.secrets.nativeAuthConfig = {
                                    connectionUser: username ?? '',
                                    connectionPassword: decodedPassword,
                                };
                                await ConnectionStorageService.save(connectionType, connectionCredentials, true);
                                if (ClustersClient.getEpoch(clusterId) !== epoch) {
                                    return null;
                                }
                                context.telemetry.properties.urlDecodePasswordSaved = 'true';
                            } catch (saveErr: unknown) {
                                const saveError = saveErr instanceof Error ? saveErr.message : String(saveErr);
                                ext.outputChannel.appendLine(
                                    l10n.t('Failed to save updated credentials: {error}', {
                                        error: saveError,
                                    }),
                                );
                            }
                        }

                        return ClustersClient.getEpoch(clusterId) === epoch ? retryClient : null;
                    }
                }

                await this.finishFailedStartup(context, failure, epoch);

                // Return null to indicate failure
                return null;
            }

            ext.outputChannel.appendLine(
                l10n.t('Connected to the cluster "{cluster}".', {
                    cluster: this.cluster.name,
                }),
            );

            this.reportConnectionAttempt(context, 'success', clustersClient);

            return clustersClient;
        });
        return result ?? null;
    }

    protected override async beforeCachedClientConnect(): Promise<void> {
        const connectionType = this.cluster.emulatorConfiguration?.isEmulator
            ? ConnectionType.Emulators
            : ConnectionType.Clusters;
        const connectionCredentials = await ConnectionStorageService.get(this.storageId, connectionType);

        if (connectionCredentials && isConnection(connectionCredentials)) {
            await this.ensureConnectionReachable(connectionCredentials.properties, this.cluster.clusterId);
        }
    }

    /**
     * Some saved connections are not directly reachable and need a source-specific preparation step
     * before we connect (e.g. a Kubernetes ClusterIP target whose `127.0.0.1:<localPort>` string only
     * works while a port-forward tunnel is active). Rather than hard-code any one source here, this
     * generic cluster node delegates to {@link ConnectionReachabilityService}: each source registers a
     * {@link import('../../services/connectionReachabilityService').ConnectionReachabilityProvider} at
     * activation, and we simply ask it to make the connection reachable based on the stored properties.
     * The call is cheap and a no-op when no provider applies (the common case). Failures propagate to
     * the connect flow's telemetry/error handling.
     *
     * @see docs/ai-and-plans/features/kubernetes-discovery/connection-reachability-providers.md
     */
    private async ensureConnectionReachable(
        connectionProperties: Record<string, unknown> | undefined,
        clusterId?: string,
    ): Promise<void> {
        await ConnectionReachabilityService.ensureReachable(connectionProperties, clusterId);
    }

    /**
     * Prompts the user for credentials using a wizard.
     * @param wizardContext The wizard context.
     * @returns True if the wizard completed successfully; false if the user canceled or an error occurred.
     */
    private async promptForCredentials(wizardContext: AuthenticateWizardContext): Promise<boolean> {
        wizardContext.telemetry.properties.authFlowOrigin = 'savedConnection';
        const wizard = new AzureWizard(wizardContext, {
            promptSteps: [
                new ChooseAuthMethodStep(),
                new SelectEntraTokenSourceStep<AuthenticateWizardContext>(
                    (context) => context.selectedAuthMethod,
                    (context, method) => {
                        context.selectedAuthMethod = method;
                        context.isAuthMethodUpdated = true;
                    },
                ),
                new ProvideUserNameStep(),
                new ProvidePasswordStep(),
                new SaveCredentialsStep(),
            ],
            title: l10n.t('Authenticate to connect with your DocumentDB cluster'),
            showLoadingPrompt: true,
        });

        // Prompt the user for credentials
        await callWithTelemetryAndErrorHandling('connect.promptForCredentials', async (context: IActionContext) => {
            context.telemetry.properties.view = Views.ConnectionsView;

            context.errorHandling.rethrow = true;
            context.errorHandling.suppressDisplay = false;
            try {
                await wizard.prompt(); // This will prompt the user; results are stored in wizardContext
            } catch (error) {
                if (error instanceof UserCancelledError) {
                    wizardContext.aborted = true;
                }
            }
        });

        // Return true if the wizard completed successfully; false otherwise
        return !wizardContext.aborted;
    }

    /**
     * Returns the tree item representation of the cluster.
     * @returns The TreeItem object.
     */
    getTreeItem(): vscode.TreeItem {
        return buildClusterTreeItem({
            id: this.id,
            contextValue: createContextValue([
                this.getClusterTreeItemContextValue(),
                ...getCliSharingTags(this.cluster),
            ]),
            cluster: this.cluster,
            sharing: getCliSharingPresentation(this.cluster.clusterId),
        });
    }
}
