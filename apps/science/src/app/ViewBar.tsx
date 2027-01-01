import { Icon, IconButton, Toolbar } from '@pji-workbench/ui'
import { calibrationLabel } from '../features/source/source-model.js'
import type { Commands } from './useCommands.js'
import type { View } from './useView.js'

/** The line above the image: what it shows, its scale, and the tools for the whole image. */
export function ViewBar({ commands, view }: { readonly commands: Commands; readonly view: View }) {
  const { executeCommand } = commands
  const {
    analysisDataset,
    calibratedOpened,
    datasetName,
    exportViewportPng,
    hasDataset,
    opened,
    source,
  } = view
  return (
    <div className="viewport-toolbar">
      <div className="dataset-breadcrumb">
        {hasDataset ? (
          <>
            <span>{source?.source.name}</span>
            <span aria-hidden="true">/</span>
            <strong>{datasetName}</strong>
            {analysisDataset === undefined ? null : (
              <>
                <span aria-hidden="true">/</span>
                <strong>{analysisDataset.label}</strong>
              </>
            )}
          </>
        ) : (
          <span>Image viewport</span>
        )}
      </div>
      <Toolbar label="Viewport tools">
        {hasDataset ? (
          <>
            <span className="tool-hint">Wheel to zoom · Space + drag to pan</span>
            <span className="context-chip">{calibrationLabel(calibratedOpened ?? opened)}</span>
          </>
        ) : null}
        <IconButton
          disabled={!hasDataset}
          label="Fit image"
          onClick={() => executeCommand('viewport.fit')}
        >
          <Icon name="fit" />
        </IconButton>
        <IconButton
          disabled={!hasDataset}
          label="Actual pixels"
          onClick={() => executeCommand('viewport.oneToOne')}
        >
          <span className="one-to-one">1:1</span>
        </IconButton>
        <IconButton
          disabled={!hasDataset}
          label="Export rendered PNG"
          onClick={() => void exportViewportPng()}
        >
          <Icon name="download" />
        </IconButton>
      </Toolbar>
    </div>
  )
}
