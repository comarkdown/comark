# Angular rendering guide

Guide to rendering Markdown documents in Angular 21+ applications.

## Basic usage

Use the `Markdown` standalone component to render Markdown:

```typescript
// app.component.ts
import { Component } from '@angular/core'
import { Markdown } from '@comark/angular'

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown [value]="content" />
  `,
})
export class AppComponent {
  content = `
# Hello World

This is **markdown** content.

::alert{type="info"}
Important message
::
`
}
```

### With a pre-parsed document

Use `MarkdownDocument` when you already have a parsed document:

```typescript
import { Component } from '@angular/core'
import { MarkdownDocument } from '@comark/angular'
import { parseMarkdown } from 'comark'
import type { MarkdownDocument as MarkdownDocumentType } from 'comark'

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [MarkdownDocument],
  template: `
    @if (document) {
      <comark-markdown-document [value]="document" [components]="customComponents" />
    }
  `,
})
export class AppComponent {
  document: MarkdownDocumentType | null = null

  async ngOnInit() {
    this.document = await parseMarkdown('# Hello World')
  }
}
```

---

## Custom components

Map custom Angular components to Comark element tags:

```typescript
import { Component, Type } from '@angular/core'
import { Markdown } from '@comark/angular'
import { CustomAlertComponent } from './custom-alert.component'
import { CustomCardComponent } from './custom-card.component'

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown [value]="content" [components]="customComponents" />
  `,
})
export class AppComponent {
  content = '::alert{type="info"}\nHello\n::'

  customComponents: Record<string, Type<any>> = {
    alert: CustomAlertComponent,
    card: CustomCardComponent,
  }
}
```

### Component resolution order

Components are resolved by checking these keys in order:
1. `Prose{PascalTag}`, for example `ProseH1` for `<h1>` tags
2. `PascalTag`, for example `Alert` for `::alert` components
3. `tag`, for example `alert` for `::alert` components

### Custom component example

Custom components receive Comark element attributes as `@Input()` properties. Children are projected via `<ng-content />`:

```typescript
// custom-alert.component.ts
import { Component, Input, ChangeDetectionStrategy } from '@angular/core'

@Component({
  selector: 'custom-alert',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [class]="'alert alert-' + type" role="alert">
      <ng-content />
    </div>
  `,
  styles: [`
    .alert {
      display: flex;
      padding: 1rem;
      border-radius: 0.5rem;
      margin-bottom: 1rem;
    }
    .alert-info { background-color: #e3f2fd; color: #1976d2; }
    .alert-warning { background-color: #fff3e0; color: #f57c00; }
    .alert-error { background-color: #ffebee; color: #d32f2f; }
    .alert-success { background-color: #e8f5e9; color: #388e3c; }
  `],
})
export class CustomAlertComponent {
  @Input() type: string = 'info'
  @Input() __node: any
}
```

### Custom heading example

```typescript
// custom-heading.component.ts
import { Component, Input, ChangeDetectionStrategy } from '@angular/core'

@Component({
  selector: 'custom-heading',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 [id]="id" class="custom-heading">
      <ng-content />
    </h1>
  `,
  styles: [`
    .custom-heading {
      font-family: 'Inter', sans-serif;
      font-weight: 700;
      margin-bottom: 1rem;
    }
  `],
})
export class CustomHeadingComponent {
  @Input() id?: string
  @Input() __node: any
}
```

---

## Dynamic component resolution

Components are resolved at runtime. The `components` input is a plain `Record<string, Type<any>>` mapping tag names to Angular component classes.

The renderer uses Angular's `createComponent` API to instantiate components dynamically, and `reflectComponentType` to inspect which `@Input()` properties the component accepts. Only matching inputs are set.

```typescript
import { Component, Type } from '@angular/core'
import { Markdown } from '@comark/angular'

@Component({
  selector: 'app-docs',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown [value]="content" [components]="componentMap" />
  `,
})
export class DocsComponent {
  content = '::tabs\n#tab1\nContent 1\n#tab2\nContent 2\n::'

  componentMap: Record<string, Type<any>> = {}

  async ngOnInit() {
    // Lazy-load components
    const { TabsComponent } = await import('./tabs.component')
    const { AlertComponent } = await import('./alert.component')
    this.componentMap = {
      tabs: TabsComponent,
      alert: AlertComponent,
    }
  }
}
```

---

## Content projection (slots)

Comark named slots map to Angular's content projection.

### Markdown with slots

```markdown
::card
#header
## Card Title

#content
Main content here with **Markdown** support

#footer
Footer text
::
```

### Custom component with slots

Named slots are rendered into `<div slot="name" style="display: contents">` elements and appended to the component's host element. Use CSS attribute selectors or `@ContentChildren` to target them:

```typescript
// card.component.ts
import { Component, ChangeDetectionStrategy } from '@angular/core'

@Component({
  selector: 'custom-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card">
      <div class="card-header">
        <ng-content select="[slot=header]" />
      </div>
      <div class="card-content">
        <ng-content />
      </div>
      <div class="card-footer">
        <ng-content select="[slot=footer]" />
      </div>
    </div>
  `,
  styles: [`
    .card {
      border: 1px solid #e5e7eb;
      border-radius: 0.5rem;
      overflow: hidden;
    }
    .card-header {
      background-color: #f9fafb;
      padding: 1rem;
      border-bottom: 1px solid #e5e7eb;
    }
    .card-content { padding: 1rem; }
    .card-footer {
      background-color: #f9fafb;
      padding: 1rem;
      border-top: 1px solid #e5e7eb;
    }
  `],
})
export class CardComponent {}
```

### Nested slots

```markdown
::tabs
#tab1
### First Tab
Content for tab 1

#tab2
### Second Tab
Content for tab 2
::
```

---

## Streaming mode

Enable streaming mode for incremental rendering of live content (for example, AI-generated output):

```typescript
import { Component } from '@angular/core'
import { Markdown } from '@comark/angular'
import { caret } from 'comark/effects'

@Component({
  selector: 'app-streaming',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown
      [value]="content"
      [streaming]="isStreaming"
      [effects]="effects"
    />
  `,
})
export class StreamingComponent {
  effects = [caret()]
  content = ''
  isStreaming = true

  async ngOnInit() {
    const response = await fetch('/api/stream')
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      this.content += decoder.decode(value)
    }

    this.isStreaming = false
  }
}
```

### Stream effects

The `effects` input takes an array of effects from `comark/effects`, such as `caret()` and `fade()`. Define the array once as a class field so effects keep their state between renders:

```typescript
import { caret, fade } from 'comark/effects'

export class StreamingComponent {
  // Default pulsing caret
  effects = [caret()]

  // Fade in new text and use a custom CSS class for the caret
  // effects = [fade(), caret({ class: 'my-caret' })]
}
```

```html
<comark-markdown [value]="content" [streaming]="true" [effects]="effects" />
```

The caret is a `<span>` with a pulsing CSS animation, appended to the last text node during streaming. Effects run in array order and never modify the parsed document.

### Summary mode

Render only content before `<!-- more -->`:

```typescript
<comark-markdown [value]="content" [summary]="true" />
```

---

## Prose components

`MarkdownDocument` renders standard HTML elements natively. Override them with custom components using the `Prose` prefix:

```typescript
import { Component, Type } from '@angular/core'
import { Markdown } from '@comark/angular'
import { ProseH1Component } from './prose/prose-h1.component'
import { ProseCodeComponent } from './prose/prose-code.component'

@Component({
  selector: 'app-docs',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown [value]="content" [components]="components" />
  `,
})
export class DocsComponent {
  content = '# Hello World'

  components: Record<string, Type<any>> = {
    ProseH1: ProseH1Component,
    ProseCode: ProseCodeComponent,
  }
}
```

---

## Props & inputs

Custom components receive Comark element attributes as `@Input()` properties. The renderer uses `reflectComponentType` to inspect accepted inputs and sets only matching ones.

```typescript
// data-table.component.ts
import { Component, Input, ChangeDetectionStrategy } from '@angular/core'

@Component({
  selector: 'data-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table>
      @if (columns && columns.length > 0) {
        <thead>
          <tr>
            @for (col of columns; track col) {
              <th>{{ col }}</th>
            }
          </tr>
        </thead>
      }
      <tbody>
        <ng-content />
      </tbody>
    </table>
  `,
})
export class DataTableComponent {
  @Input() columns?: string[]   // From {:columns='["Name","Age"]'}
  @Input() sortable?: boolean   // From {sortable}
  @Input() __node?: any         // Original Comark node
}
```

**Usage in Markdown:**

```markdown
::data-table{:columns='["Name", "Age", "Email"]' sortable}
Table content here
::
```

### Property parsing rules

- Props starting with `:` are parsed as booleans or JSON
- Standard HTML attributes pass through as strings
- `__node` gives access to the raw AST node (set automatically if the component declares it as an `@Input()`)

### Accessing node structure

```typescript
@Input() __node?: any

// Node structure: [tag, props, ...children]
get tag() { return this.__node?.[0] }
get nodeProps() { return this.__node?.[1] || {} }
get nodeChildren() { return this.__node?.slice(2) || [] }
```

---

## Data binding

The `data` input passes runtime values for `:prop` and `{{ }}` resolution in Markdown:

```typescript
import { Component } from '@angular/core'
import { Markdown } from '@comark/angular'
import { binding, Binding } from '@comark/angular/plugins/binding'

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown
      [value]="content"
      [plugins]="plugins"
      [components]="components"
      [data]="data"
    />
  `,
})
export class AppComponent {
  content = 'Hello {{ data.user.name }}, you have {{ data.count }} messages.'

  plugins = [binding()]
  components = { Binding }
  data = {
    user: { name: 'Alice' },
    count: 42,
  }
}
```

---

## Pre-configured components

Use `defineMarkdownComponent` or `defineMarkdownDocumentComponent` to create pre-configured components with default plugins and component mappings:

### defineMarkdownComponent

```typescript
// docs-markdown.component.ts
import { defineMarkdownComponent } from '@comark/angular'
import math from '@comark/plugin-katex'
import { Math } from '@comark/plugin-katex/angular'
import mermaid from '@comark/plugin-beautiful-mermaid'
import { Mermaid } from '@comark/plugin-beautiful-mermaid/angular'

export const DocsMarkdown = defineMarkdownComponent({
  plugins: [math(), mermaid()],
  components: { Math, Mermaid },
  class: 'prose dark:prose-invert',
})
```

Use the pre-configured component:

```typescript
import { Component } from '@angular/core'
import { DocsMarkdown } from './docs-markdown.component'

@Component({
  selector: 'app-docs',
  standalone: true,
  imports: [DocsMarkdown],
  template: `
    <docs-markdown [value]="content" />
  `,
})
export class DocsComponent {
  content = '# Math: $E = mc^2$'
}
```

Instance-level `components` and `plugins` are merged with the config-level defaults at runtime.

### defineMarkdownDocumentComponent

```typescript
import { defineMarkdownDocumentComponent } from '@comark/angular'
import { Math } from '@comark/plugin-katex/angular'

export const DocsMarkdownDocument = defineMarkdownDocumentComponent({
  components: { Math },
})
```

### provideMarkdown and provideMarkdownDocument (AOT-safe)

Factory-created component classes cannot be resolved in `imports` under AOT (NG1010). For AOT builds, import the static components and register the config providers once at bootstrap. Every Markdown component in the app inherits that config:

```typescript
import { bootstrapApplication } from '@angular/platform-browser'
import { AppComponent } from './app.component'
import { provideMarkdown, provideMarkdownDocument } from '@comark/angular'
import math from '@comark/plugin-katex'
import { Math } from '@comark/plugin-katex/angular'
import mermaid from '@comark/plugin-beautiful-mermaid'
import { Mermaid } from '@comark/plugin-beautiful-mermaid/angular'

bootstrapApplication(AppComponent, {
  providers: [
    provideMarkdown({
      plugins: [math(), mermaid()],
      components: { Math, Mermaid },
      class: 'prose dark:prose-invert',
    }),
    provideMarkdownDocument({ components: { Math } }),
  ],
})
```

Components only import the static component. No provider or wrapper is needed in each component:

```typescript
import { Component } from '@angular/core'
import { Markdown } from '@comark/angular'

@Component({
  selector: 'app-docs',
  standalone: true,
  imports: [Markdown],
  template: `<comark-markdown [value]="content" />`,
})
export class DocsComponent {
  content = '# Math: $E = mc^2$'
}
```

The same applies to `<comark-markdown-document>`: import `MarkdownDocument` and it picks up `provideMarkdownDocument` from the root injector. Use a signal for an asynchronously parsed document so zoneless change detection sees the update:

```typescript
import { Component, OnInit, signal } from '@angular/core'
import { parseMarkdown, type MarkdownDocument as MarkdownDocumentType } from 'comark'
import { MarkdownDocument } from '@comark/angular'

@Component({
  selector: 'app-docs',
  standalone: true,
  imports: [MarkdownDocument],
  template: `@if (document(); as document) { <comark-markdown-document [value]="document" /> }`,
})
export class DocsComponent implements OnInit {
  readonly document = signal<MarkdownDocumentType | undefined>(undefined)

  async ngOnInit(): Promise<void> {
    this.document.set(await parseMarkdown('# Hello'))
  }
}
```

Both helpers return config `Provider` objects for `MARKDOWN_CONFIG` and `MARKDOWN_DOCUMENT_CONFIG`. Providers can also be scoped to a route or an ancestor component; the closest injector wins. Instance-level `options`, `plugins`, `components`, and `transformNode` inputs merge with the global config and win on conflict. Config plugins run first; a same-name instance plugin replaces the config plugin. Config `transformNode` runs before the instance's own transform. The `defineMarkdown*` factories above remain for JIT apps that disable AOT and import `@angular/compiler`.

---

## Plugins

Core plugin re-exports under `@comark/angular/plugins/*` use **named exports** (camelCased from the plugin path, such as `toc`, `security`, `taskList`, `headingLinks`, or `binding`), because the Angular Package Format strips `export default`:

```typescript
import { toc } from '@comark/angular/plugins/toc'
import { security } from '@comark/angular/plugins/security'
```

### Math (KaTeX)

```typescript
import { Component } from '@angular/core'
import { Markdown } from '@comark/angular'
import math from '@comark/plugin-katex'
import { Math } from '@comark/plugin-katex/angular'
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown [value]="content" [plugins]="plugins" [components]="components" />
  `,
})
export class AppComponent {
  content = 'Inline $E = mc^2$ and block:\n\n$$\n\\int_0^\\infty e^{-x} dx = 1\n$$'
  plugins = [math()]
  components = { Math }
}
```

> **Note:** Import `@comark/plugin-katex/katex.css` in your global styles to load KaTeX styles.

### Mermaid

```typescript
import { Component } from '@angular/core'
import { Markdown } from '@comark/angular'
import mermaid from '@comark/plugin-beautiful-mermaid'
import { Mermaid } from '@comark/plugin-beautiful-mermaid/angular'

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [Markdown],
  template: `
    <comark-markdown [value]="content" [plugins]="plugins" [components]="components" />
  `,
})
export class AppComponent {
  content = '```mermaid\ngraph TD\n  A --> B\n```'
  plugins = [mermaid()]
  components = { Mermaid }
}
```

The Mermaid component watches the `<html>` element for `.dark` class changes and re-renders diagrams automatically.

### Binding

```typescript
import { binding, Binding } from '@comark/angular/plugins/binding'

// See the "Data binding" section above for usage.
```

---

## Performance

All `@comark/angular` components use:

- **Standalone components**: no `NgModule` required
- **`ChangeDetectionStrategy.OnPush`**: minimal change detection overhead
- **Dynamic component creation** via `createComponent`: runtime instantiation without wrapper modules
- **`reflectComponentType`**: sets only inputs that the component declares

---

[Back to skill guide](../SKILL.md)
