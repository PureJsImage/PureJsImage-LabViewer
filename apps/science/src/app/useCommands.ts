import type { WorkbenchActionHost } from '@pji-workbench/actions'
import type { RpcJsonObject } from '@pji-workbench/contracts'
import {
  type CommandContext,
  type CommandId,
  getCommandAvailability,
  operationTitle,
  resolveShortcut,
  type WorkbenchActionId,
  workbenchActionRegistry,
  workbenchCommands,
} from '@pji-workbench/domain-science'
import type { ScriptActionInvoker } from '@pji-workbench/scripts'
import type { PaletteCommand } from '@pji-workbench/ui'
import { useCallback, useEffect, useMemo } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { ACTIVE_ACTION_SIGNAL, type ToolboxOperation } from './action-values.js'
import { isForImage } from './keys.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { View } from './useView.js'

/** The same words as in the menus and the help. */
const COMMAND_WORDS: Readonly<Partial<Record<CommandId, string>>> = {
  'source.open-local': 'Open files',
  'workspace.openProject': 'Open a saved project',
  'workspace.openSample': 'Open sample SEM image',
  'workspace.new': 'New project',
  'workspace.save': 'Save the project',
  'workspace.export': 'Export the project as a file',
  'workspace.undo': 'Undo',
  'workspace.redo': 'Redo',
  'viewport.fit': 'Fit the image',
  'viewport.oneToOne': 'One image pixel on one screen pixel',
  'panel.agent': 'Show the agent',
  'theme.toggle': 'Switch between dark and light',
}
const NEEDS_IMAGE = 'Open an image first'
const NOT_NOW: Readonly<Partial<Record<CommandId, string>>> = {
  'workspace.undo': 'Nothing to undo',
  'workspace.redo': 'Nothing to redo',
}

/** Every button, shortcut and palette entry runs its action through here. */
export function useCommands({
  actionHost,
  commandContext,
  history,
  isCovered,
  messages,
  panels,
  session,
  view,
}: {
  readonly actionHost: WorkbenchActionHost<CommandContext>
  readonly commandContext: CommandContext
  readonly history: WorkspaceHistoryControls
  /** Something lies over the image, such as a paper. */
  readonly isCovered: boolean
  readonly messages: Messages
  readonly panels: Panels
  readonly session: AnalysisSession
  readonly view: View
}) {
  const { historyState } = history
  const { setError } = messages
  const { closeInspector, showInspector } = panels
  const { activity, analysisCatalog, analysisState, setAnalysisState } = session
  const { hasDataset } = view

  const scriptInvoker = useMemo<ScriptActionInvoker>(
    () => ({
      invoke: (id, version, input, mode) =>
        mode === 'dry-run'
          ? actionHost.dryRun(id, version, input, commandContext, ACTIVE_ACTION_SIGNAL)
          : actionHost.execute(id, version, input, commandContext, ACTIVE_ACTION_SIGNAL),
      cancel: () =>
        activity.current.analysis?.abort(
          new DOMException('Cancelled with the active sandbox script.', 'AbortError'),
        ),
    }),
    [actionHost, commandContext, activity],
  )
  const scriptActionManifest = useMemo(() => workbenchActionRegistry.manifest(), [])

  const executeAction = useCallback(
    (id: WorkbenchActionId): void => {
      void actionHost
        .execute(id, 1, {}, commandContext, ACTIVE_ACTION_SIGNAL)
        .catch((actionError: unknown) =>
          setError(actionError instanceof Error ? actionError.message : 'Action failed.'),
        )
    },
    [actionHost, commandContext, setError],
  )

  const executeCommand = useCallback((id: CommandId): void => executeAction(id), [executeAction])

  const requestToolboxOperation = useCallback(
    (operation: ToolboxOperation, parameters: RpcJsonObject, mode: 'preview' | 'apply'): void => {
      void actionHost
        .execute(
          'analysis.request-execute',
          1,
          {
            operationId: operation.id,
            operationVersion: operation.version,
            parameters,
            mode,
          },
          commandContext,
          ACTIVE_ACTION_SIGNAL,
        )
        .catch((actionError: unknown) =>
          setAnalysisState((current) => ({
            ...current,
            message: actionError instanceof Error ? actionError.message : 'Operation failed.',
          })),
        )
    },
    [actionHost, commandContext, setAnalysisState],
  )

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return
      // A run ends first. The next Escape closes the panel.
      if (
        event.key === 'Escape' &&
        analysisState.busy &&
        event.target instanceof Element &&
        event.target.closest('.inspector-panel, .bottom-panel')
      ) {
        event.preventDefault()
        activity.current.cancelAnalysis('Cancelled')
        return
      }
      if (
        event.key === 'Escape' &&
        showInspector &&
        event.target instanceof Element &&
        event.target.closest('.inspector-panel') &&
        !event.target.closest('[role="dialog"]')
      ) {
        closeInspector()
        return
      }
      const command = resolveShortcut(event, {
        hasDataset,
        canUndo: historyState.undo.length > 0,
        canRedo: historyState.redo.length > 0,
        isCovered,
      })
      if (command === undefined) return
      // The single letters F and 1 belong to the image.
      if (!event.ctrlKey && !event.metaKey && !isForImage(event.target)) return
      event.preventDefault()
      executeCommand(command)
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [
    activity,
    analysisState.busy,
    closeInspector,
    executeCommand,
    hasDataset,
    isCovered,
    historyState.redo.length,
    historyState.undo.length,
    showInspector,
  ])

  const paletteCommands = useMemo<readonly PaletteCommand[]>(() => {
    const availability = getCommandAvailability({
      hasDataset,
      canUndo: historyState.undo.length > 0,
      canRedo: historyState.redo.length > 0,
      isCovered,
    })
    const commands = workbenchCommands.flatMap(({ id, label, shortcut }) => {
      const words = COMMAND_WORDS[id]
      if (words === undefined) return []
      const disabled = !availability[id]
      return [
        {
          id,
          label: words,
          keywords: label,
          ...(shortcut === undefined ? {} : { shortcut }),
          ...(disabled ? { disabled, detail: NOT_NOW[id] ?? NEEDS_IMAGE } : {}),
        },
      ]
    })
    const descriptors = analysisCatalog?.capabilities['operationDescriptors']
    const operations: PaletteCommand[] = Array.isArray(descriptors)
      ? descriptors.flatMap((candidate) => {
          if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate))
            return []
          const id = candidate['id']
          const title = candidate['title']
          if (typeof id !== 'string' || typeof title !== 'string') return []
          return [
            {
              id: `operation:${id}`,
              label: operationTitle(id, title),
              keywords: `operation ${title}`,
              ...(hasDataset ? { detail: 'Operation' } : { detail: NEEDS_IMAGE, disabled: true }),
            },
          ]
        })
      : []
    return [...commands, ...operations]
  }, [analysisCatalog, hasDataset, isCovered, historyState.redo.length, historyState.undo.length])

  /** The folder picker, or the picker for a ZIP archive. */
  const openLocalOmeZarr = (kind: 'directory' | 'zip'): void =>
    void actionHost
      .execute(
        'source.open-ome-zarr-local-resource',
        1,
        { kind },
        commandContext,
        ACTIVE_ACTION_SIGNAL,
      )
      .catch((actionError: unknown) =>
        setError(actionError instanceof Error ? actionError.message : 'Action failed.'),
      )

  return {
    executeAction,
    executeCommand,
    openLocalOmeZarr,
    paletteCommands,
    requestToolboxOperation,
    scriptActionManifest,
    scriptInvoker,
  } as const
}

export type Commands = ReturnType<typeof useCommands>
