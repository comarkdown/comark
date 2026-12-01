<img src="https://github.com/comarkdown/comark/blob/main/assets/banner.jpg" width="100%" alt="Comark banner" />

# @comark/react

[![npm version](https://img.shields.io/npm/v/@comark/react?color=black)](https://npmx.dev/@comark/react)
[![npm downloads](https://img.shields.io/npm/dm/@comark/react?color=black)](https://npm.chart.dev/@comark/react)
[![CI](https://img.shields.io/github/actions/workflow/status/comarkdown/comark/ci.yml?branch=main&color=black)](https://github.com/comarkdown/comark/actions/workflows/ci.yml)
[![Documentation](https://img.shields.io/badge/Documentation-black?logo=readme&logoColor=white)](https://comark.dev/rendering/react)
[![license](https://img.shields.io/github/license/comarkdown/comark?color=black)](https://github.com/comarkdown/comark/blob/main/LICENSE)

React renderer for [Comark](https://comark.dev). Render Markdown with custom React components, streaming support, and Server Components.

## Features

- `<Markdown>` component for rendering Markdown
- Custom React components for any Comark tag
- Streaming support with auto-close and stream effects such as caret and fade via `comark/effects`
- React Server Components and SSR support
- Plugins for math, Mermaid, Shiki highlighting, binding, and more
- Full TypeScript support

## Installation

```bash
npm install @comark/react
# or
pnpm add @comark/react
```

## Usage

```tsx
import { Markdown } from '@comark/react'
import math from '@comark/plugin-katex'
import { Math } from '@comark/plugin-katex/react'

const content = `# Hello\n\nThis is **Comark** in React.`

export default function App() {
  return (
    <Markdown components={{ math: Math }} plugins={[math()]}>
      {content}
    </Markdown>
  )
}
```

### Custom components

```tsx
import { Markdown } from '@comark/react'
import { Alert } from './components/Alert'

<Markdown components={{ alert: Alert }}>{content}</Markdown>
```

```mdc
::alert{type="warning"}
Heads up!
::
```

### Streaming

Streaming reuses completed blocks as text is appended. Keep parser options and plugins stable between updates. Set `streaming` to `false` when the stream ends to parse the complete document.

```tsx
import { Markdown } from '@comark/react'
import { caret } from 'comark/effects'

const effects = [caret()]

<Markdown streaming={isStreaming} effects={effects}>
  {content}
</Markdown>
```

## Documentation

Full guide and API reference at [comark.dev/rendering/react](https://comark.dev/rendering/react).

## License

Made with ❤️

Published under [MIT License](https://github.com/comarkdown/comark/blob/main/LICENSE).
