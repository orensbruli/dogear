import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mark, Undo } from '../types'
import { neighbour } from './neighbour'
import { arrange, sameRow } from './arrange'
import { rowTarget } from './row'
import { inherit } from './inherit'

const PANE = 'dogear'
const USAGE = 'Usage: /bm [list] | pane | add [note] | go <n> | rename <n> <note> | rm <n>'

// Session state redraws the rows that read it; $.store keeps it across runs.
const marksAtom = atom({ plugin: 'dogear', key: 'marks' } as const, [] as Mark[])

// The pane row being renamed ('' for none) and the last change made there.
const editingAtom = atom({ plugin: 'dogear', key: 'editing' } as const, '')
const undoAtom = atom({ plugin: 'dogear', key: 'undo' } as const, null as Undo | null)

const excerpt = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 60)

const stamp = (at: number) => {
  const date = new Date(at)
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`

  return `${day} ${two(date.getHours())}:${two(date.getMinutes())}`
}

// Time alone for today's bookmarks, the date too for older ones.
const when = (at: number | undefined, now: number) => {
  if (at === undefined) return ''
  const [day, time] = stamp(at).split(' ')

  return day === stamp(now).split(' ')[0] ? `${time} ` : `${day} ${time} `
}

const line = (mark: Mark, index: number) => {
  const when = mark.at === undefined ? '' : `[${stamp(mark.at)}] `
  const text = excerpt(mark.text)
  const label = mark.note ? `${mark.note}: ${text}` : text

  return `${index + 1}. ${when}${label}`
}

// A session that was forked (sent to the background, /branch) keeps the message
// uuids under a new session id, so its marks are found by the rows it holds.
const load = async ($: EngineInterface): Promise<Mark[]> => {
  const session = await $.session.id()
  const own = (await $.store.get(session)) as Mark[] | undefined
  // An empty list is the person's own: nothing to inherit over it.
  if (own !== undefined) return own

  const lists: Mark[][] = []
  for (const key of await $.store.keys()) lists.push((await $.store.get(key)) as Mark[])
  if (lists.every(list => list.length === 0)) return []
  const found = await $.session.messages({ last: 4096 })
  if ('deny' in found) return []
  const marks = inherit(lists, found)
  if (marks.length > 0) await $.store.set(session, marks)

  return marks
}

// Whether the pane's focus ring moved. A refusal is answered, not thrown.
const moveFocus = async ($: EngineInterface, key: string): Promise<boolean> => {
  const { deny } = await $.ui
    .focus({ requestId: PANE, key })
    .catch((error: unknown) => ({ deny: String(error) }))
  if (deny) $.ui.log(`dogear: focus refused: ${deny}`, { to: 'debug' })

  return !deny
}

export const register: Register = on => {
  // The bookmark last marked or jumped to: where next and prev start from.
  let cursor: string | undefined
  // The key of the pane element holding the focus ring.
  let focused: string | undefined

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
    const saved = await load($)
    await update($, marksAtom, () => saved)

    return next(e)
  })

  on('command.run', { command: ['bm', 'bm-add', 'bm-next', 'bm-prev', 'bm-pane'] }, async ($, e) => {
    const words = e.args.trim().split(/\s+/)
    // `/bm-add note` reads as `/bm add note`.
    const [verb = '', ...rest] = e.command === 'bm' ? words : [e.command.slice(3), ...words]
    const session = await $.session.id()
    let marks = await load($)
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
      await update($, undoAtom, () => null)
    }

    if (verb === '' || verb === 'list') {
      return { text: marks.map(line).join('\n') || 'No bookmarks.' }
    }

    if (verb === 'pane') {
      if ((await $.ui.panes()).some(pane => pane.id === PANE)) {
        await $.ui.close({ id: PANE })

        return { text: 'Bookmarks pane closed.' }
      }
      await update($, editingAtom, () => '')
      await update($, undoAtom, () => null)
      focused = undefined
      await $.ui.open({ id: PANE, title: 'Bookmarks', focus: true, closeOnEscape: true })

      return { text: 'Bookmarks pane opened.' }
    }

    if (verb === 'add') {
      const selection = await $.ui.selection()
      const selected = selection?.requestId
      const found = await $.session.messages({ last: 4096 })
      if ('deny' in found) return { text: `Cannot read: ${found.deny}` }
      const message = selected
        ? found.find(
            m => sameRow(selected, m.uuid ?? '') || m.toolUses.some(t => t.tool_use_id === selected),
          )
        : found.findLast(m => m.role === 'assistant' && m.text !== '')
      // Notices, command output and just-typed prompts have no stored message.
      if (selected && !message) return { text: 'That row cannot be bookmarked.' }
      const requestId = selected ?? message?.uuid
      if (!requestId) return { text: 'No row to mark.' }
      const existing = marks.findIndex(m => sameRow(m.requestId, requestId))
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
    if (!marks.some(m => sameRow(m.requestId, e.requestId))) return next(e)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Text color="yellow">⚑ bookmark</Text>
        {await next(e)}
      </Box>
    )
  })

  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    focused = e.element

    return next(e)
  })

  // Up and Down move between rows; Tab still reaches ✎ and ✕.
  on('ui.key', { component: 'Pane', requestId: PANE, key: ['up', 'down'] }, async ($, e, next) => {
    const isTyping = focused?.startsWith('note:')
    if (isTyping || e.ctrl || e.shift || e.meta) return next(e)
    const marks = await read($, marksAtom)
    const target = rowTarget(
      marks.map(m => m.requestId),
      focused,
      e.key === 'up' ? 'up' : 'down',
      (await read($, undoAtom)) !== null,
    )
    if (target) {
      // Where the ring cannot be moved, the key keeps its usual effect.
      if (!(await moveFocus($, target))) return next(e)
      focused = target
    }

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const marks = await read($, marksAtom)
    const editing = await read($, editingAtom)
    const undo = await read($, undoAtom)
    const now = await $.clock.now()
    // Room left once the number, the two actions and the gaps are drawn.
    const width = Math.max(10, e.props.bodyColumns - 14)

    // Handlers read the store again: the list may have changed since the draw.
    const change = async (edit: (stored: Mark[]) => Mark[]) => {
      const session = await $.session.id()
      const stored = ((await $.store.get(session)) as Mark[] | undefined) ?? []
      const marks = edit(stored)
      await $.store.set(session, marks)
      await update($, marksAtom, () => marks)
    }

    const jump = async (mark: Mark) => {
      const moved = await $.ui.scroll({ to: { requestId: mark.requestId }, block: 'start' })
      if (moved.deny) $.ui.toast(`Not moved: ${moved.deny}`)
      else cursor = mark.requestId
    }

    const startEditing = async (mark: Mark) => {
      await update($, editingAtom, () => mark.requestId)
      // Best effort: where the ring cannot be moved, a click reaches the field.
      await moveFocus($, `note:${mark.requestId}`)
    }

    const rename = async (mark: Mark, note: string) => {
      if (note.trim() !== mark.note) {
        await change(stored =>
          stored.map(m => (m.requestId === mark.requestId ? { ...m, note: note.trim() } : m)),
        )
        await update($, undoAtom, () => ({ action: 'rename' as const, mark }))
      }
      await update($, editingAtom, () => '')
    }

    const remove = async (mark: Mark) => {
      await change(stored => stored.filter(m => m.requestId !== mark.requestId))
      await update($, undoAtom, () => ({ action: 'delete' as const, mark }))
    }

    // Puts the bookmark back as it was before the delete or the rename.
    const restore = async ({ mark }: Undo) => {
      const found = await $.session.messages({ last: 4096 })
      await change(stored => {
        const all = [...stored.filter(m => m.requestId !== mark.requestId), mark]

        return 'deny' in found ? all : arrange(all, found)
      })
      await update($, undoAtom, () => null)
    }

    return (
      <Box flexDirection="column">
        {marks.length === 0 && <Text dimColor>No bookmarks.</Text>}
        {marks.map((mark, index) => (
          <Box key={mark.requestId} flexDirection="row" gap={1}>
            {editing === mark.requestId ? (
              <Input
                key={`note:${mark.requestId}`}
                autoFocus
                value={mark.note}
                placeholder={excerpt(mark.text).slice(0, width)}
                submitLabel="save"
                onSubmit={note => rename(mark, note)}
              />
            ) : (
              <Button
                key={`go:${mark.requestId}`}
                plain
                hotkey={index < 9 ? String(index + 1) : undefined}
                onPress={() => jump(mark)}
              >
                {`${when(mark.at, now)}${mark.note || excerpt(mark.text)}`.slice(0, width)}
              </Button>
            )}
            <Button key={`edit:${mark.requestId}`} plain onPress={() => startEditing(mark)}>
              ✎
            </Button>
            <Button key={`rm:${mark.requestId}`} plain onPress={() => remove(mark)}>
              ✕
            </Button>
          </Box>
        ))}
        {undo && (
          <Button key="undo" plain hotkey="u" onPress={() => restore(undo)}>
            {`Undo ${undo.action}`}
          </Button>
        )}
      </Box>
    )
  })
}
