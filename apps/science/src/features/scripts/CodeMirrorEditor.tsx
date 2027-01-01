import { autocompletion, type CompletionContext } from '@codemirror/autocomplete'
import { javascript } from '@codemirror/lang-javascript'
import { basicSetup, EditorView } from 'codemirror'
import { useEffect, useRef } from 'react'

function apiCompletion(apiNames: readonly string[]) {
  const options = apiNames.map((name) => ({
    label: `lab.${name}`,
    type: 'function',
    apply: `lab.${name}`,
    detail: '@lab/api',
  }))
  return (context: CompletionContext) => {
    const word = context.matchBefore(/(?:lab\.)?[\w.]*/u)
    // Names come on their own only after "lab", so no list opens in a comment.
    if (word === null || (!context.explicit && !word.text.startsWith('lab'))) return null
    return { from: word.from, options, validFor: /(?:lab\.)?[\w.]*/u }
  }
}

export function CodeMirrorEditor({
  apiNames,
  initialValue,
  language,
  onChange,
  onEditorState,
}: Readonly<{
  apiNames: readonly string[]
  initialValue: string
  language: 'javascript' | 'json' | 'typescript'
  onChange(value: string): void
  onEditorState?(state: {
    readonly selectionAnchor: number
    readonly selectionHead: number
    readonly scrollTop: number
  }): void
}>) {
  const parent = useRef<HTMLDivElement>(null)
  const initialDocument = useRef(initialValue)
  const onChangeRef = useRef(onChange)
  const onEditorStateRef = useRef(onEditorState)
  onChangeRef.current = onChange
  onEditorStateRef.current = onEditorState

  useEffect(() => {
    const element = parent.current
    if (element === null) return
    // The page allows no style elements. In a root of its own the editor uses style sheets that
    // it makes itself, and these work.
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' })
    const editor = new EditorView({
      doc: initialDocument.current,
      parent: root,
      root,
      extensions: [
        basicSetup,
        javascript({ typescript: language === 'typescript' }),
        autocompletion({ override: [apiCompletion(apiNames)] }),
        EditorView.contentAttributes.of({ 'aria-label': 'Script source editor' }),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current(update.state.doc.toString())
          const selection = update.state.selection.main
          onEditorStateRef.current?.({
            selectionAnchor: selection.anchor,
            selectionHead: selection.head,
            scrollTop: update.view.scrollDOM.scrollTop,
          })
        }),
        EditorView.theme({
          '&': { height: '100%', color: 'var(--wb-text)', backgroundColor: 'var(--wb-background)' },
          '.cm-scroller': { overflow: 'auto', font: '400 12px / 18px var(--wb-font-mono)' },
          '.cm-content': { caretColor: 'var(--wb-text)' },
          '&.cm-focused': { outline: '2px solid var(--wb-accent)', outlineOffset: '-2px' },
          '& .cm-cursor': { borderLeftColor: 'var(--wb-text)' },
          // The colors of the words are made for a white page. This one is a little darker, and a
          // dark page turns the colors around. Each has a contrast of 4.8 or more to its line.
          '.cm-line > span': { filter: 'var(--code-words)' },
          '& .cm-gutters': {
            color: 'var(--wb-text-muted)',
            backgroundColor: 'var(--wb-background)',
            borderRight: '1px solid var(--wb-border)',
          },
          '& .cm-activeLine, & .cm-activeLineGutter': {
            backgroundColor: 'var(--wb-surface-hover)',
          },
          '& .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
            { backgroundColor: 'var(--wb-accent-surface)' },
          '& .cm-tooltip, & .cm-panels': {
            color: 'var(--wb-text)',
            backgroundColor: 'var(--wb-surface-raised)',
            borderColor: 'var(--wb-border)',
          },
          '& .cm-tooltip-autocomplete > ul > li[aria-selected]': {
            color: 'var(--wb-accent-text)',
            backgroundColor: 'var(--wb-accent)',
          },
          '& .cm-panels :is(input, button)': {
            color: 'var(--wb-text)',
            background: 'var(--wb-surface)',
            border: '1px solid var(--wb-border)',
          },
        }),
      ],
    })
    return () => editor.destroy()
  }, [apiNames, language])

  return <div className="script-studio__editor" ref={parent} />
}
