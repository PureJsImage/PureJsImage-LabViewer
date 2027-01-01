import { expect, it } from 'vitest'
import { createViewNumber } from '../src/app/view-number.js'

it('lets an answer through while the view is the same', () => {
  const view = createViewNumber()
  const answers: string[] = []
  const answer = view.only((value: string) => answers.push(value))
  answer('first')
  answer('second')
  expect(answers).toEqual(['first', 'second'])
})

it('drops an answer for an older view, also when a newer one came first', () => {
  const view = createViewNumber()
  const answers: string[] = []
  const older = view.only((value: string) => answers.push(value))
  view.raise()
  const newer = view.only((value: string) => answers.push(value))
  newer('plane 3')
  older('plane 2')
  expect(answers).toEqual(['plane 3'])
  view.raise()
  newer('plane 3 again')
  expect(answers).toEqual(['plane 3'])
})
