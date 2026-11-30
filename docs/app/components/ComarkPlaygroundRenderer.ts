import { defineMarkdownDocumentComponent } from '@comark/vue'
import { Math } from '@comark/plugin-katex/vue'
import '@comark/plugin-katex/katex.css'
import { Mermaid } from '@comark/vue/plugins/mermaid'
import { Binding } from '@comark/vue/plugins/binding'

export default defineMarkdownDocumentComponent({
  name: 'ComarkPlaygroundRenderer',
  components: {
    Math,
    Mermaid,
    Binding,
  },
})
