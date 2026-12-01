---
title: 'Mermaid Diagrams in React Markdown'
description: 'A React and Vite app that renders Mermaid fenced code blocks in Markdown with the Comark mermaid plugin.'
navigation:
  title: 'Mermaid diagrams (React)'
  icon: i-simple-icons-mermaid
---

::code-explorer
---
org: comarkdown
repo: comark@8d0c4a8023b71e8588ee6328820a2f26f2285232
path: examples/3.plugins/react-vite-mermaid
defaultValue: src/App.tsx
---
::

This example renders fenced `mermaid` code blocks as SVG diagrams in React and Vite using `@comark/plugin-beautiful-mermaid`.

## Features

- Parses fenced `mermaid` code blocks into `Mermaid` nodes with the `mermaid` plugin.
- Renders flowcharts, sequence diagrams, state diagrams, and class diagrams as SVG through the `Mermaid` React component.
- Accepts per-diagram theme, width, and height props in the fence info string.

## Usage

1. Install the plugin:
   ```bash
   npm install @comark/react @comark/plugin-beautiful-mermaid
   ```

2. Import the `mermaid` plugin and `Mermaid` component:
   ```tsx
   import { MarkdownClient } from '@comark/react'
   import mermaid from '@comark/plugin-beautiful-mermaid'
   import { Mermaid } from '@comark/plugin-beautiful-mermaid/react'
   ```

3. Pass the plugin and component to `MarkdownClient`:
   ```tsx
   <MarkdownClient
     value={content}
     components={{ Mermaid }}
     plugins={[mermaid()]}
   />
   ```

4. Add a `mermaid` code block to your Markdown:
   ````markdown
   ```mermaid
   graph TD
       A[Start] --> B[End]
   ```
   ````

## Theme support

Set a theme for an individual diagram in the fence attributes:

````markdown
```mermaid {theme='zinc-dark'}
sequenceDiagram
    participant A
    participant B
    A->>B: Hello
```
````

## Learn more

- [Mermaid plugin documentation](/plugins/official/beautiful-mermaid)
- [React rendering](/rendering/react)
- [Mermaid documentation](https://mermaid.js.org)
