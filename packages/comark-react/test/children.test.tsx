import { describe, expect, it } from 'vitest'
import { renderToReadableStream } from 'react-dom/server'
import { Markdown } from '../src/components/Markdown'

describe('Markdown children', () => {
  it.each([false, true])('joins text and expressions with streaming: %s', async (streaming) => {
    const name = 'Ada'
    const draft = false
    const stream = await renderToReadableStream(
      <Markdown streaming={streaming}>
        Hello **{name}**{draft && ' (draft)'}, {2} new messages
      </Markdown>
    )

    expect(await new Response(stream).text()).toContain('<p>Hello <strong>Ada</strong>, 2 new messages</p>')
  })
})
