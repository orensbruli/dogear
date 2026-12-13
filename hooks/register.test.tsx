import { expect, mock, test } from 'claude-code/testing'

import { neighbour } from './neighbour'
import { rowTarget } from './row'
import { inherit } from './inherit'
import { sameRow } from './arrange'

test('a marked reply is drawn with the flag', async ($, on) => {
  on('state.get', () => ({
    value: {
      value: [{ requestId: 'abc', note: 'n', text: 't' }],
      version: 1,
    },
  }))

  const ui = await $.ui.mount({
    plugin: 'dogear',
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'abc',
    props: { text: 'hello', isFirstOfReply: true },
  })

  expect(await ui.find({ type: 'Text', text: /bookmark/ })).toBeDefined()
  await ui.unmount()
})

test('add, list, rename and rm keep the stored marks', async ($, on) => {
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('clock.now', () => ({ value: 0 }))
  on('ui.selection', () => ({ value: undefined }))
  on('session.messages', () => ({
    value: [{ role: 'assistant', text: 'the\nreply', toolUses: [], uuid: 'abc' }],
  }))

  const run = async (args: string) =>
    (await $.command.run({ command: 'bm', args } as never)).text ?? ''

  expect(await run('add first')).toContain('first: the reply')
  expect(await run('list')).toMatch(/^1\. \[\d{4}-\d\d-\d\d \d\d:\d\d\] first/)
  expect(await run('rename 1 second one')).toContain('second one: the reply')
  expect(await run('rename 1')).toContain('Usage')
  expect(await run('rm 2')).toBe('No such bookmark.')
  expect(await run('rm 1')).toBe('Removed #1')
  expect(await run('list')).toBe('No bookmarks.')
})

test('next and prev step through the list and wrap', () => {
  const list = [{ requestId: 'a' }, { requestId: 'b' }, { requestId: 'c' }]
  const id = (cursor: string | undefined, step: 1 | -1) =>
    neighbour(list, cursor, step)?.requestId

  expect(id(undefined, 1)).toBe('a')
  expect(id(undefined, -1)).toBe('c')
  expect(id('c', 1)).toBe('a')
  expect(id('a', -1)).toBe('c')
  expect(id('b', 1)).toBe('c')
})

test('the pane renames, deletes and restores a bookmark', async ($, on) => {
  mock.store(on, { s1: [{ requestId: 'abc', note: 'my note', text: 't', at: 0 }] })
  on('session.id', () => ({ value: 's1' }))
  on('clock.now', () => ({ value: 0 }))
  on('ui.log', () => ({ value: undefined }))
  on('session.messages', () => ({
    value: [{ role: 'assistant', text: 't', toolUses: [], uuid: 'abc' }],
  }))

  const list = async () =>
    (await $.command.run({ command: 'bm', args: 'list' } as never)).text ?? ''
  await list()

  const ui = await $.ui.mount({
    plugin: 'dogear',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'dogear',
    props: {
      title: 'Bookmarks',
      isFocused: true,
      bodyColumns: 60,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  })

  await ui.press({ key: 'edit:abc' })
  await ui.input({ key: 'note:abc', text: 'renamed' })
  expect(await list()).toContain('renamed')
  await ui.press({ key: 'undo' })
  expect(await list()).toContain('my note')
  await ui.press({ key: 'edit:abc' })
  await ui.input({ key: 'note:abc', text: 'renamed' })
  await ui.press({ key: 'rm:abc' })
  expect(await list()).toBe('No bookmarks.')
  await ui.press({ key: 'undo' })
  expect(await list()).toContain('renamed')
  await ui.unmount()
})

test('bm-pane opens the pane, then closes it', async ($, on) => {
  const open: string[] = []
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('ui.panes', () => ({
    value: open.map(id => ({ id, title: id, isShown: true })) as never,
  }))
  on('ui.open', () => {
    open.push('dogear')

    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    open.pop()

    return { value: undefined }
  })

  const run = async () =>
    (await $.command.run({ command: 'bm-pane', args: '' } as never)).text

  expect(await run()).toBe('Bookmarks pane opened.')
  expect(await run()).toBe('Bookmarks pane closed.')
})

test('add refuses duplicates and numbers follow the conversation', async ($, on) => {
  let selected = 'late'
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('clock.now', () => ({ value: 0 }))
  on('ui.selection', () => ({ value: { text: selected, requestId: selected } }))
  on('session.messages', () => ({
    value: ['early', 'late'].map(uuid => ({ role: 'assistant', text: uuid, toolUses: [], uuid })),
  }))

  const run = async (args: string) =>
    (await $.command.run({ command: 'bm', args } as never)).text ?? ''

  expect(await run('add')).toContain('1. ')
  selected = 'early'
  expect(await run('add')).toMatch(/ 1\. .*early/)
  expect(await run('add')).toContain('Already bookmarked')
  expect((await run('list')).split('\n')).toHaveLength(2)
  expect(await run('list')).toMatch(/early\n2\. .*late/)
})

test('up and down move between rows and skip the actions', () => {
  const ids = ['a', 'b']

  expect(rowTarget(ids, undefined, 'down', false)).toBe('go:a')
  expect(rowTarget(ids, 'go:a', 'down', false)).toBe('go:b')
  expect(rowTarget(ids, 'edit:a', 'down', false)).toBe('go:b')
  expect(rowTarget(ids, 'rm:b', 'up', false)).toBe('go:a')
  expect(rowTarget(ids, 'go:b', 'down', false)).toBeUndefined()
  expect(rowTarget(ids, 'go:b', 'down', true)).toBe('undo')
  expect(rowTarget(ids, 'undo', 'up', true)).toBe('go:b')
})

test('a forked session inherits the marks of the rows it holds', () => {
  const mark = (requestId: string, note: string, at: number) => ({ requestId, note, text: '', at })
  const messages = ['a', 'b'].map(uuid => ({ uuid, toolUses: [] }))
  const found = inherit(
    [[mark('b', 'old', 1)], [mark('b', 'new', 2), mark('a', '', 2)], [mark('z', 'other', 3)]],
    messages,
  )

  expect(found.map(m => `${m.requestId}:${m.note}`).join()).toBe('a:,b:new')
})

test('a block row id matches its message uuid, not another block', () => {
  const uuid = '11111111-2222-3333-4444-555555555555'
  const first = '11111111-2222-3333-4444-000000000000'
  const second = '11111111-2222-3333-4444-000000000001'

  expect(sameRow(first, uuid)).toBe(true)
  expect(sameRow(first, second)).toBe(false)
  expect(inherit([[{ requestId: first, note: '', text: '' }]], [{ uuid, toolUses: [] }])).toHaveLength(1)
})

test('add refuses a row the transcript does not hold', async ($, on) => {
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('ui.selection', () => ({ value: { text: '/bm', requestId: 'placeholder' } }))
  on('session.messages', () => ({
    value: [{ role: 'assistant', text: 't', toolUses: [], uuid: 'abc' }],
  }))

  const run = async (args: string) =>
    (await $.command.run({ command: 'bm', args } as never)).text

  expect(await run('add')).toBe('That row cannot be bookmarked.')
  expect(await run('list')).toBe('No bookmarks.')
})
