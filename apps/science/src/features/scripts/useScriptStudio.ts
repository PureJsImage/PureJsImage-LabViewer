import type { RecipeDocumentV1 } from '@pji-workbench/plugin-sdk'
import { useState } from 'react'

/** Whether Script Studio is open, and with which recipe or saved script. */
export function useScriptStudio() {
  const [scriptStudioOpen, setScriptStudioOpen] = useState(false)
  const [scriptRecipe, setScriptRecipe] = useState<RecipeDocumentV1>()
  const [scriptArtifactId, setScriptArtifactId] = useState<string>()

  return {
    scriptArtifactId,
    scriptRecipe,
    scriptStudioOpen,
    setScriptArtifactId,
    setScriptRecipe,
    setScriptStudioOpen,
  } as const
}

export type ScriptStudioState = ReturnType<typeof useScriptStudio>
