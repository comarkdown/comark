<script setup lang="ts">
import { parseMarkdown } from 'comark'
import shiki from '@comark/vue/plugins/shiki'
import rangi from '@comark/vue/plugins/rangi'
import math from '@comark/vue/plugins/math'
import binding from '@comark/vue/plugins/binding'
import emoji from '@comark/vue/plugins/emoji'
import mermaid from '@comark/vue/plugins/mermaid'
import jsonRender from '@comark/vue/plugins/json-render'
import footnotes, { Footnote } from '@comark/vue/plugins/footnotes'
import punctuation from '@comark/vue/plugins/punctuation'
import breaks from '@comark/vue/plugins/breaks'
import titleDescription from '@comark/vue/plugins/title-description'
import toc from '@comark/vue/plugins/toc'
import summary from '@comark/vue/plugins/summary'
import security from '@comark/vue/plugins/security'
import linkify from '@comark/vue/plugins/linkify'
import frontmatter from '@comark/vue/plugins/frontmatter'
import html from '@comark/vue/plugins/html'
import alert from '@comark/vue/plugins/alert'
import taskList from '@comark/vue/plugins/task-list'
import components from '@comark/vue/plugins/components'
import attributes from '@comark/vue/plugins/attributes'

import { renderMarkdown } from 'comark/render'
import { Splitpanes, Pane } from 'splitpanes'
import { generationErrorMessage, playgroundExamples } from '~/constants'
import resolveComponent from '~/utils/components-manifest'
import { decodeShareHash, encodeShareHash } from '~/utils/share'
import PromptInput from '~/components/playground/PromptInput.vue'
import GeneratingIndicator from '~/components/playground/GeneratingIndicator.vue'
import { useLocalStorage, useTimeoutFn, watchDebounced } from '@vueuse/core'
import { useCompletion } from '@ai-sdk/vue'
import type { MarkdownDocument, ComarkPlugin } from 'comark'
import VueJsonPretty from 'vue-json-pretty'

const router = useRouter()
const route = useRoute()
const knownExamples = playgroundExamples.map((e) => e.value)
const selectedExample = computed({
  get: () =>
    knownExamples.includes(route.query.example as string) ? (route.query.example as string) : knownExamples[0],
  set: (value: string) => {
    if (knownExamples.includes(value)) {
      router.push({ query: { example: value } })
    }
  },
})
const currentExample = computed(
  () => playgroundExamples.find((e) => e.value === selectedExample.value) ?? playgroundExamples[0]!
)

watch(
  () => route.query.example,
  (example) => {
    if (example !== selectedExample.value) {
      router.replace({ query: { ...route.query, example: selectedExample.value }, hash: route.hash })
    }
  },
  { immediate: true }
)

const markdown = ref<string>(currentExample.value.content.trim())
const document = ref<MarkdownDocument | null>(null)
const parseTime = ref<number>(0)
const nodeCount = ref<number>(0)
const error = ref<string | null>(null)
const generationError = ref<string | null>(null)
const parsing = ref<boolean>(false)

const colorMode = useColorMode()
const isDark = computed(() => colorMode.value === 'dark')

const pluginToggles = useLocalStorage(
  'comark-playground-plugins',
  {
    shiki: true,
    rangi: false,
    pierreHighlights: false,
    math: true,
    emoji: true,
    mermaid: true,
    jsonRender: true,
    footnotes: true,
    punctuation: false,
    breaks: false,
    binding: true,
    // Keeps the `headings` key so toggles saved before the plugin rename still apply.
    headings: false,
    toc: false,
    summary: false,
    security: false,
  },
  { mergeDefaults: true }
)

const parseOptions = useLocalStorage(
  'comark-playground-parse-options',
  {
    autoUnwrap: true,
    autoClose: true,
    linkify: true,
  },
  { mergeDefaults: true }
)

const pluginDefs = [
  {
    key: 'emoji',
    label: 'Emoji',
    icon: 'i-lucide-smile',
    factory: () => emoji(),
  },
  {
    key: 'shiki',
    label: 'Shiki Syntax Highlighting',
    icon: 'i-lucide-code',
    factory: () => shiki(),
  },
  {
    key: 'rangi',
    label: 'Rangi Syntax Highlighting',
    icon: 'i-lucide-gauge',
    factory: () => rangi(),
  },
  {
    key: 'pierreHighlights',
    label: 'Pierre Syntax Highlighting',
    icon: 'i-lucide-cpu',
    // Loaded on first use: the module inlines and compiles a ~300 KB wasm lexer.
    factory: (): ComarkPlugin => ({
      name: 'pierre-highlights',
      async post(state) {
        const { pierreHighlightsCodeBlocks } = await import('@comark/vue/plugins/pierre-highlights')
        state.tree = pierreHighlightsCodeBlocks(state.tree)
      },
    }),
  },
  {
    key: 'mermaid',
    label: 'Mermaid Diagrams',
    icon: 'i-simple-icons:mermaid',
    factory: () => mermaid(),
  },
  {
    key: 'math',
    label: 'Mathematics (KaTeX)',
    icon: 'i-lucide-calculator',
    factory: () => math(),
  },
  {
    key: 'jsonRender',
    label: 'JSON Render',
    icon: 'i-lucide-braces',
    factory: () => jsonRender(),
  },
  {
    key: 'footnotes',
    label: 'Footnotes',
    icon: 'i-lucide-footprints',
    factory: () => footnotes(),
  },
  {
    key: 'punctuation',
    label: 'Punctuation',
    icon: 'i-lucide-quote',
    factory: () => punctuation(),
  },
  {
    key: 'binding',
    label: 'Binding',
    icon: 'i-lucide-link',
    factory: () => binding(),
  },
  {
    key: 'breaks',
    label: 'Breaks',
    icon: 'i-lucide-corner-down-left',
    factory: () => breaks(),
  },
  {
    key: 'headings',
    label: 'Title & Description',
    icon: 'i-lucide-heading',
    factory: () => titleDescription(),
  },
  {
    key: 'toc',
    label: 'Table of Contents',
    icon: 'i-lucide-list-tree',
    factory: () => toc(),
  },
  {
    key: 'summary',
    label: 'Summary',
    icon: 'i-lucide-text-quote',
    factory: () => summary(),
  },
  {
    key: 'security',
    label: 'Security',
    icon: 'i-lucide-shield',
    factory: () => security(),
  },
] as const

type PluginKey = (typeof pluginDefs)[number]['key']

const highlighters = ['shiki', 'rangi', 'pierreHighlights'] as const

function setPluginEnabled(key: PluginKey, enabled: boolean): void {
  // Only one syntax highlighter runs at a time.
  if (enabled && (highlighters as readonly string[]).includes(key)) {
    for (const other of highlighters) if (other !== key) pluginToggles.value[other] = false
  }
  pluginToggles.value[key] = enabled
}

const parseOptionDefs = [
  {
    key: 'autoUnwrap',
    label: 'Auto Unwrap',
    icon: 'i-lucide-ungroup',
  },
  {
    key: 'autoClose',
    label: 'Auto Close',
    icon: 'i-lucide-shield-check',
  },
  {
    key: 'linkify',
    label: 'Auto Convert urls to links',
    icon: 'i-lucide-link',
  },
] as const

// The other defaults always run; registering them explicitly lets linkify be toggled on its own.
const activePlugins = computed<ComarkPlugin[]>(() => [
  ...(parseOptions.value.linkify ? [linkify()] : []),
  frontmatter(),
  html(),
  alert(),
  taskList(),
  components(),
  attributes(),
  ...pluginDefs
    .filter((p) => pluginToggles.value[p.key as keyof typeof pluginToggles.value])
    .map((p) => p.factory() as ComarkPlugin),
])

const enabledPluginCount = computed<number>(() => Object.values(pluginToggles.value).filter(Boolean).length)

const activeTab = ref('preview')
const tabs = [
  { label: 'Preview', value: 'preview', icon: 'i-lucide-eye' },
  { label: 'AST', value: 'ast', icon: 'i-lucide-git-branch' },
  { label: 'Formatted', value: 'formatted', icon: 'i-lucide-code' },
]

const currentTab = computed(() => activeTab.value)

function countNodes(nodes: unknown[]): number {
  let count = 0
  for (const node of nodes) {
    count++
    if (Array.isArray(node) && node.length > 2) {
      for (let i = 2; i < node.length; i++) {
        if (Array.isArray(node[i])) {
          count += countNodes([node[i]])
        } else if (typeof node[i] === 'string') {
          count++
        }
      }
    }
  }
  return count
}

async function updatePreview(): Promise<void> {
  if (!markdown.value.trim()) {
    document.value = null
    parseTime.value = 0
    nodeCount.value = 0
    error.value = null
    return
  }
  parsing.value = true
  const start = performance.now()
  try {
    const result = await parseMarkdown(markdown.value, {
      plugins: activePlugins.value,
      autoUnwrap: parseOptions.value.autoUnwrap,
      autoClose: parseOptions.value.autoClose,
      registerDefaultPlugins: false,
    })
    document.value = result
    parseTime.value = Math.round((performance.now() - start) * 10) / 10
    nodeCount.value = countNodes(result.nodes)
    error.value = null
  } catch (err: any) {
    error.value = err.message || 'Failed to parse markdown'
    console.error('[Comark] Parse error:', err)
  } finally {
    parsing.value = false
  }
}

// Read before the router rewrites the query, since a shared link carries its Markdown in the hash.
const sharedHash = import.meta.client ? window.location.hash : ''

// The hash this playground wrote last, so the route watcher can tell its own writes from Back and Forward.
let writtenHash = sharedHash

async function writeShareHash(): Promise<string> {
  const source = markdown.value
  const hash = source === currentExample.value.content.trim() ? '' : await encodeShareHash(source)
  // Text typed while this encoded gets its own write, and this older one mustn't replace it.
  if (source !== markdown.value) return window.location.href
  writtenHash = hash
  // Through the router, so the history entry Back returns to keeps the hash.
  await router.replace({ query: route.query, hash })
  return new URL(router.resolve({ query: route.query, hash }).href, window.location.origin).href
}

const toast = useToast()

// Counts restores, so a slow decode from an earlier navigation can't overwrite a later one.
let restores = 0

async function restoreShareHash(hash: string): Promise<void> {
  const restore = ++restores
  try {
    const shared = await decodeShareHash(hash)
    if (restore !== restores) return
    markdown.value = shared ?? currentExample.value.content.trim()
  } catch {
    if (restore !== restores) return
    markdown.value = currentExample.value.content.trim()
    toast.add({
      title: "This link's Markdown couldn't be read",
      description: 'The link may be cut off. Showing the example instead.',
      color: 'error',
      icon: 'i-lucide-link-2-off',
    })
  }
}

// Text typed while a restore decodes is newer than the link, so that restore mustn't replace it.
watch(markdown, () => restores++, { flush: 'sync' })
watchDebounced(markdown, updatePreview, { debounce: 300 })
watchDebounced(markdown, writeShareHash, { debounce: 300 })
watchDebounced([activePlugins, parseOptions], updatePreview, { deep: true, debounce: 300 })
onMounted(async () => {
  if (sharedHash) await restoreShareHash(sharedHash)
  nextTick(() => updatePreview())
})

const copied = ref(false)
const { start: showCopied } = useTimeoutFn(() => (copied.value = false), 1500, { immediate: false })

async function shareComark(): Promise<void> {
  // The ClipboardItem takes a promise, so the write starts inside the click, which Safari requires, and gets the URL
  // once encoded. The click mustn't reach the body: in Safari, Monaco starts its own clipboard write on every click
  // there, and that write cancels this one.
  const url = writeShareHash().then((href) => new Blob([href], { type: 'text/plain' }))
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': url })])
  } catch {
    toast.add({
      title: "The link couldn't be copied",
      description: 'Copy it from the address bar instead.',
      color: 'error',
      icon: 'i-lucide-link-2-off',
    })
    return
  }
  copied.value = true
  showCopied()
}

watch([selectedExample, () => route.hash], ([example, hash], [previousExample]) => {
  if (example === previousExample && hash === writtenHash) return
  writtenHash = hash
  restoreShareHash(hash)
})

function resetComark(): void {
  markdown.value = currentExample.value.content.trim()
}

const formattedOutput = ref<string>('')

watchEffect(async () => {
  formattedOutput.value = document.value
    ? await renderMarkdown(document.value as any, { components: { footnotes: Footnote } })
    : ''
})

const formattedOutputModel = computed({
  get: () => formattedOutput.value,
  set: () => {},
})

const isMatch = computed(() => !!formattedOutput.value && formattedOutput.value.trim() === markdown.value.trim())

const markdownEditor = useTemplateRef<{ scrollToBottom: () => void }>('markdownEditor')

function scrollEditorToBottom() {
  nextTick(() => markdownEditor.value?.scrollToBottom())
}

const isGenerating = ref(false)

const { completion, complete } = useCompletion({
  api: '/api/generate-page',
  streamProtocol: 'data',
  onError: () => {
    generationError.value = generationErrorMessage
    markdown.value = previousMarkdown
  },
  onFinish: async () => {
    await updatePreview()
    scrollEditorToBottom()
  },
})

watch(completion, async (md) => {
  if (!md) return
  markdown.value = md
  try {
    const result = await parseMarkdown(md, {
      plugins: activePlugins.value,
      autoUnwrap: parseOptions.value.autoUnwrap,
      autoClose: true,
      registerDefaultPlugins: false,
    })
    document.value = result
  } catch {
    /* ignore intermediate parse errors */
  }
  scrollEditorToBottom()
})

let previousMarkdown = ''

async function handleGenerate(prompt: string) {
  const example = currentExample.value
  if (!example.mode) return
  previousMarkdown = markdown.value
  markdown.value = ''
  document.value = null
  error.value = null
  generationError.value = null
  isGenerating.value = true
  try {
    await complete(prompt, { body: { mode: example.mode, structure: example.content } })
  } finally {
    isGenerating.value = false
  }
}
</script>

<template>
  <div class="relative overflow-hidden h-[calc(100vh-64px)]">
    <Splitpanes class="h-full">
      <Pane
        :size="50"
        :min-size="20"
      >
        <div class="h-full flex flex-col">
          <div class="shrink-0 flex items-center gap-2 px-3 h-9 border-b border-default bg-default">
            <USelect
              v-model="selectedExample"
              :items="playgroundExamples"
              size="xs"
              color="neutral"
              variant="ghost"
              class="w-32"
            />
            <UTooltip
              v-if="markdown !== currentExample.content.trim()"
              text="Reset to example"
            >
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-rotate-ccw"
                label="Reset"
                @click="resetComark"
              />
            </UTooltip>

            <div class="flex-1" />

            <UTooltip text="Copy a link to this Markdown">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :icon="copied ? 'i-lucide-check' : 'i-lucide-share-2'"
                :label="copied ? 'Copied' : 'Share'"
                :ui="{ leadingIcon: 'size-[1.15cap]' }"
                @click.stop="shareComark"
              />
            </UTooltip>
            <span
              class="sr-only"
              aria-live="polite"
              >{{ copied ? 'Link copied' : '' }}</span
            >

            <UPopover :ui="{ content: 'p-0' }">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-settings-2"
              >
                <template #trailing>
                  <UBadge
                    size="xs"
                    color="neutral"
                    variant="subtle"
                    :label="`${enabledPluginCount}/${pluginDefs.length}`"
                  />
                </template>
              </UButton>

              <template #content>
                <div class="w-72">
                  <div class="px-3 pt-3 pb-1.5">
                    <p class="text-xs font-semibold text-muted uppercase tracking-wider">Plugins</p>
                  </div>
                  <div class="px-1 pb-1.5">
                    <button
                      v-for="plugin in pluginDefs"
                      :key="plugin.key"
                      class="flex items-center gap-2.5 w-full px-2 py-1.5 rounded-md text-sm hover:bg-elevated transition-colors"
                      @click="setPluginEnabled(plugin.key, !pluginToggles[plugin.key])"
                    >
                      <UIcon
                        :name="plugin.icon"
                        class="size-4 text-muted shrink-0"
                      />
                      <span class="flex-1 text-left truncate">{{ plugin.label }}</span>
                      <USwitch
                        :model-value="pluginToggles[plugin.key]"
                        size="xs"
                        tabindex="-1"
                        @click.stop
                        @update:model-value="setPluginEnabled(plugin.key, $event)"
                      />
                    </button>
                  </div>

                  <div class="border-t border-default" />

                  <div class="px-3 pt-2.5 pb-1.5">
                    <p class="text-xs font-semibold text-muted uppercase tracking-wider">Parse Options</p>
                  </div>
                  <div class="px-1 pb-2">
                    <button
                      v-for="opt in parseOptionDefs"
                      :key="opt.key"
                      class="flex items-center gap-2.5 w-full px-2 py-1.5 rounded-md text-sm hover:bg-elevated transition-colors"
                      @click="parseOptions[opt.key] = !parseOptions[opt.key]"
                    >
                      <UIcon
                        :name="opt.icon"
                        class="size-4 text-muted shrink-0"
                      />
                      <span class="flex-1 text-left">{{ opt.label }}</span>
                      <USwitch
                        :model-value="parseOptions[opt.key]"
                        size="xs"
                        tabindex="-1"
                        @click.stop
                        @update:model-value="parseOptions[opt.key] = $event"
                      />
                    </button>
                  </div>
                </div>
              </template>
            </UPopover>
          </div>
          <div class="relative flex-1 min-h-0">
            <Editor
              ref="markdownEditor"
              v-model="markdown"
            />
            <div
              v-if="isGenerating && !markdown"
              class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted bg-white dark:bg-[#0a0a0a]"
            >
              <UIcon
                name="i-lucide-loader-circle"
                class="size-6 animate-spin text-primary"
              />
              <span class="text-sm">Generating...</span>
            </div>
            <div
              v-if="generationError"
              class="absolute inset-x-0 bottom-24 z-20 px-4 flex justify-center"
            >
              <UAlert
                color="error"
                variant="soft"
                icon="i-lucide-circle-alert"
                :description="generationError"
                close
                class="w-full max-w-96 shadow-lg"
                :ui="{ description: 'text-xs' }"
                @update:open="generationError = null"
              />
            </div>
            <PromptInput
              v-if="currentExample.mode"
              :is-generating="isGenerating"
              :prompt="currentExample.prompt"
              floating
              @submit="handleGenerate"
            />
          </div>
        </div>
      </Pane>

      <Pane
        :size="50"
        :min-size="20"
      >
        <div class="relative h-full flex flex-col">
          <div class="shrink-0 flex items-center px-3 h-9 border-b border-default bg-default">
            <div
              v-if="document && activeTab === 'formatted'"
              class="flex-1 flex items-center gap-1.5"
            >
              <UTooltip :text="isMatch ? 'Stringify output matches source' : 'Stringify output differs from source'">
                <span class="flex items-center gap-1.5 text-xs text-muted cursor-default">
                  <span
                    class="size-2 rounded-full"
                    :class="isMatch ? 'bg-success' : 'bg-error'"
                  />
                  {{ isMatch ? 'Roundtrip match' : 'Roundtrip mismatch' }}
                </span>
              </UTooltip>
            </div>
            <div
              v-else
              class="flex-1"
            />
            <UTabs
              v-model="activeTab"
              :content="false"
              :items="tabs"
              color="neutral"
              variant="link"
              size="xs"
              class="h-full"
              :ui="{ list: 'h-full p-0 border-b-0' }"
            />
          </div>

          <div
            v-if="currentTab === 'preview'"
            class="flex-1 min-h-0 relative overflow-hidden bg-white dark:bg-neutral-900"
          >
            <GeneratingIndicator v-if="isGenerating && !document" />
            <div
              v-else-if="parsing && !document"
              class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted"
            >
              <UIcon
                name="i-lucide-loader-circle"
                class="size-6 animate-spin text-primary"
              />
              <span class="text-sm">Rendering preview...</span>
            </div>
            <div
              v-else-if="!document && !error"
              class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted"
            >
              <UIcon
                name="i-lucide-eye-off"
                class="size-8 opacity-40"
              />
              <p class="text-sm font-medium">Nothing to preview</p>
            </div>
            <UScrollArea
              v-else
              class="h-full"
              :ui="{ viewport: 'p-4 sm:p-6' }"
            >
              <UAlert
                v-if="error"
                color="error"
                variant="soft"
                icon="i-lucide-circle-alert"
                :title="error"
              />
              <div
                v-else-if="document"
                class="max-w-none"
              >
                <ComarkPlaygroundRenderer
                  :value="document"
                  :components-manifest="resolveComponent"
                />
              </div>
            </UScrollArea>
          </div>

          <UScrollArea
            v-else-if="currentTab === 'ast'"
            class="flex-1 min-h-0"
            :ui="{ viewport: 'p-4' }"
          >
            <VueJsonPretty
              v-if="document"
              :data="document as any"
              :theme="isDark ? 'dark' : 'light'"
              :deep="6"
              show-line
            />
          </UScrollArea>

          <div
            v-else-if="currentTab === 'formatted'"
            class="flex-1 min-h-0"
          >
            <Editor
              v-model="formattedOutputModel"
              language="mdc"
              :read-only="true"
            />
          </div>

          <div class="shrink-0 flex items-center gap-4 px-4 h-7 border-t border-default bg-default">
            <span class="flex items-center gap-1 text-xs text-muted">
              <UIcon
                name="i-lucide-git-branch"
                class="size-3"
              />
              {{ nodeCount }} nodes
            </span>
            <span class="flex items-center gap-1 text-xs text-muted">
              <UIcon
                name="i-lucide-timer"
                class="size-3"
              />
              {{ parseTime }}ms
            </span>
            <span class="flex items-center gap-1 text-xs text-muted">
              <UIcon
                name="i-lucide-puzzle"
                class="size-3"
              />
              {{ enabledPluginCount }} plugins
            </span>
          </div>
        </div>
      </Pane>
    </Splitpanes>
  </div>
</template>

<style>
@import 'splitpanes/dist/splitpanes.css';
@import 'vue-json-pretty/lib/styles.css';

.splitpanes--vertical > .splitpanes__splitter {
  width: 1px !important;
  background: var(--ui-border);
  margin: 0 !important;
}

.vjs-value-string {
  color: var(--ui-primary) !important;
}

.vjs-tree-node.is-highlight,
.vjs-tree-node:hover {
  background-color: var(--color-primary-200) !important;
}

.vjs-tree-node.dark.is-highlight,
.vjs-tree-node.dark:hover {
  background-color: var(--color-primary-800) !important;
}

.vjs-tree-node .vjs-tree-node-actions,
.vjs-tree-node.dark .vjs-tree-node-actions {
  background-color: var(--color-primary-200) !important;
}

.vjs-tree-node .vjs-indent-unit.has-line {
  border-left-color: var(--ui-border);
}

.vjs-tree-node .vjs-tree-brackets:hover {
  color: var(--ui-primary);
}
</style>
