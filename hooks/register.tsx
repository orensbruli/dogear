import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Mark } from '../types'
import { neighbour } from './neighbour'
import { arrange } from './arrange'

const PANE = 'dogear'
const USAGE = 'Usage: /bm [list] | pane | add [note] | go <n> | rename <n> <note> | rm <n>'

// Session state redraws the rows that read it; $.store keeps it across runs.
const marksAtom = atom({ plugin: 'dogear', key: 'marks' } as const, [] as Mark[])

const excerpt = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 60)

const stamp = (at: number) => {
  const date = new Date(at)
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`

  return `${day} ${two(date.getHours())}:${two(date.getMinutes())}`
}

const line = (mark: Mark, index: number) => {
  const when = mark.at === undefined ? '' : `[${stamp(mark.at)}] `
  const text = excerpt(mark.text)
  const label = mark.note ? `${mark.note}: ${text}` : text

  return `${index + 1}. ${when}${label}`
}

export const register: Register = on => {
  // The bookmark last marked or jumped to: where next and prev start from.
  let cursor: string | undefined

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'bm',
      description: 'Bookmarks: add [note] | list | go <n> | rename <n> <note> | rm <n>',
    })
    // Argument-less forms, so that keybindings.json can run them.
    await $.command.register({ name: 'bm-add', description: 'Bookmark the selection or last reply' })
    await $.command.register({ name: 'bm-next', description: 'Jump to the next bookmark' })
    await $.command.register({ name: 'bm-prev', description: 'Jump to the previous bookmark' })
    await $.command.register({ name: 'bm-pane', description: 'Open or close the bookmarks pane' })
    const saved = (await $.store.get(await $.session.id())) as Mark[] | undefined
    await update($, marksAtom, () => saved ?? [])

    return next(e)
  })

  on('command.run', { command: ['bm', 'bm-add', 'bm-next', 'bm-prev', 'bm-pane'] }, async ($, e) => {
    const words = e.args.trim().split(/\s+/)
    // `/bm-add note` reads as `/bm add note`.
    const [verb = '', ...rest] = e.command === 'bm' ? words : [e.command.slice(3), ...words]
    const session = await $.session.id()
    let marks = ((await $.store.get(session)) as Mark[] | undefined) ?? []
    // The numbers shown always follow the conversation; this also tidies up
    // lists saved by earlier versions.
    if (marks.length > 1) {
      const found = await $.session.messages({ last: 4096 })
      if (!('deny' in found)) marks = arrange(marks, found)
    }
    await update($, marksAtom, () => marks)

    const save = async () => {
      await $.store.set(session, marks)
      await update($, marksAtom, () => [...marks])
    }

    if (verb === '' || verb === 'list') {
      return { text: marks.map(line).join('\n') || 'No bookmarks.' }
    }

    if (verb === 'pane') {
      if ((await $.ui.panes()).some(pane => pane.id === PANE)) {
        await $.ui.close({ id: PANE })

        return { text: 'Bookmarks pane closed.' }
      }
      await $.ui.open({ id: PANE, title: 'Bookmarks', focus: true, closeOnEscape: true })

      return { text: 'Bookmarks pane opened.' }
    }

    if (verb === 'add') {
      const selection = await $.ui.selection()
      const selected = selection?.requestId
      const found = await $.session.messages({ last: 4096 })
      if ('deny' in found) return { text: `Cannot read: ${found.deny}` }
      const message = selected
        ? found.find(m => m.uuid === selected)
        : found.findLast(m => m.role === 'assistant' && m.text !== '')
      const requestId = selected ?? message?.uuid
      if (!requestId) return { text: 'No row to mark.' }
      const existing = marks.findIndex(m => m.requestId === requestId)
      const duplicate = marks[existing]
      if (duplicate) return { text: `Already bookmarked: ${line(duplicate, existing)}` }
      const mark = {
        requestId,
        note: rest.join(' '),
        // What was selected says more than how the message starts.
        text: (selected ? selection.text : message?.text)?.slice(0, 80) || '(tool row)',
        at: await $.clock.now(),
      }
      marks = arrange([...marks, mark], found)
      cursor = requestId
      await save()

      return {
        text: `Marked (${selected ? 'selection' : 'last reply'}) ${line(mark, marks.indexOf(mark))}`,
      }
    }

    let index = Number(rest[0]) - 1

    if (verb === 'next' || verb === 'prev') {
      if (marks.length === 0) return { text: 'No bookmarks.' }
      const target = neighbour(marks, cursor, verb === 'next' ? 1 : -1)
      index = marks.findIndex(m => m.requestId === target?.requestId)
    }

    const mark = marks[index]

    if (verb === 'go' || verb === 'next' || verb === 'prev') {
      if (!mark) return { text: 'No such bookmark.' }
      const moved = await $.ui.scroll({
        to: { requestId: mark.requestId },
        block: 'start',
      })
      if (moved.deny) return { text: `Not moved: ${moved.deny}` }
      cursor = mark.requestId

      return { text: `Jumped to #${index + 1}` }
    }

    if (verb === 'rename') {
      const note = rest.slice(1).join(' ')
      if (!mark) return { text: 'No such bookmark.' }
      if (!note) return { text: USAGE }
      const renamed = { ...mark, note }
      marks[index] = renamed
      await save()

      return { text: `Renamed ${line(renamed, index)}` }
    }

    if (verb === 'rm') {
      if (!mark) return { text: 'No such bookmark.' }
      marks.splice(index, 1)
      await save()

      return { text: `Removed #${index + 1}` }
    }

    return { text: USAGE }
  })

  on('ui.render', { component: ['UserMessage', 'AssistantMessage', 'ToolUse'] }, async ($, e, next) => {
    const marks = await read($, marksAtom)
    if (!marks.some(m => m.requestId === e.requestId)) return next(e)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Text color="yellow">⚑ bookmark</Text>
        {await next(e)}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const marks = await read($, marksAtom)

    return (
      <Box flexDirection="column">
        {marks.length === 0 && <Text dimColor>No bookmarks.</Text>}
        {marks.map((mark, index) => (
          <Button
            key={`${index}:${mark.requestId}`}
            plain
            hotkey={index < 9 ? String(index + 1) : undefined}
            onPress={async () => {
              const moved = await $.ui.scroll({ to: { requestId: mark.requestId }, block: 'start' })
              if (moved.deny) $.ui.toast(`Not moved: ${moved.deny}`)
              else cursor = mark.requestId
            }}
          >
            {mark.note || excerpt(mark.text)}
          </Button>
        ))}
      </Box>
    )
  })
}
