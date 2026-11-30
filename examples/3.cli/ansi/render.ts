import { readFile } from 'node:fs/promises'
import { printAnsi } from '@comark/ansi'
import shiki from '@comark/ansi/plugins/shiki'
import math from '@comark/plugin-katex'
import { Math } from '@comark/plugin-katex/ansi'

const md = await readFile('source.md', 'utf-8')
await printAnsi(md, {
  plugins: [shiki(), math()],
  components: { Math },
})
