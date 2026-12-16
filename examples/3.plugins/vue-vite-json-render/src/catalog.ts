import { defineCatalog } from '@json-render/core'
import { schema } from '@json-render/vue'
import { z } from 'zod'

export const catalog = defineCatalog(schema, {
  components: {
    Card: {
      props: z.object({ title: z.string(), description: z.string().nullable() }),
      slots: ['default'],
      description: 'Container card for grouping content',
    },
    Stack: {
      props: z.object({ direction: z.enum(['row', 'column']).nullable() }),
      slots: ['default'],
      description: 'Lays out its children in a row or a column',
    },
    Text: {
      props: z.object({ content: z.string() }),
      description: 'A paragraph of text',
    },
    Badge: {
      props: z.object({ label: z.string() }),
      description: 'A short status label',
    },
    Input: {
      props: z.object({ value: z.string().nullable(), placeholder: z.string().nullable() }),
      description: 'A text input; bind `value` with $bindState',
    },
    Button: {
      props: z.object({ label: z.string() }),
      description: 'A button that emits `press`',
    },
  },
  // The app passes action handlers to JSONUIProvider instead.
  actions: {},
})
