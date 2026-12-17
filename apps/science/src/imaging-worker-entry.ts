import { installImagingWorker } from '@pji-workbench/imaging'
import {
  createMaterialsAnalysisExtension,
  TOOLBOX_DOCUMENTATION,
  TOOLBOX_PRESETS,
} from '@pji-workbench/materials-analysis'

installImagingWorker({
  analysisExtensions: [createMaterialsAnalysisExtension()],
  analysisCatalog: {
    documentation: TOOLBOX_DOCUMENTATION,
    presets: TOOLBOX_PRESETS,
  },
})
